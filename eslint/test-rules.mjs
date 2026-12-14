import { parse } from "@babel/parser";
import { babelPlugins, walk } from "./no-effects.mjs";

const BANNED_MEMBERS = {
  "vi.mock": "mock",
  "performance.now": "timing",
  "it.only": "only",
  "describe.only": "only",
  "test.only": "only",
};

function memberName(node) {
  if (node.type !== "MemberExpression" || node.computed) return undefined;
  if (node.object.type !== "Identifier" || node.property.type !== "Identifier") return undefined;
  return `${node.object.name}.${node.property.name}`;
}

const LIMITS = { testsPerFile: 30, testsPerDescribe: 15, eachRows: 10, describeDepth: 2 };

const SNAPSHOT_MATCHERS = new Set([
  "toMatchSnapshot",
  "toMatchInlineSnapshot",
  "toThrowErrorMatchingSnapshot",
  "toThrowErrorMatchingInlineSnapshot",
  "toMatchFileSnapshot",
]);

const EQUALITY_MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);

const LITERALS = new Set([
  "StringLiteral",
  "NumericLiteral",
  "BooleanLiteral",
  "NullLiteral",
  "BigIntLiteral",
  "TemplateLiteral",
  "ObjectExpression",
  "ArrayExpression",
]);

function isConstant(node) {
  const value = unwrap(node);
  if (!value) return false;
  if (value.type === "TemplateLiteral") return value.expressions.length === 0;
  if (value.type === "ArrayExpression") return value.elements.every((element) => element && isConstant(element));
  if (value.type === "ObjectExpression") {
    return value.properties.every((property) => property.type === "ObjectProperty" && !property.computed && isConstant(property.value));
  }
  return LITERALS.has(value.type);
}

function unwrap(node) {
  let current = node;
  while (current && (current.type === "TSAsExpression" || current.type === "TSSatisfiesExpression")) {
    current = current.expression;
  }
  return current;
}

function testCall(node) {
  if (node.type !== "CallExpression") return undefined;
  let callee = node.callee;
  let table;
  if (callee.type === "CallExpression") {
    if (memberName(callee.callee)?.endsWith(".each")) table = callee.arguments[0];
    callee = callee.callee;
  }
  const base = callee.type === "MemberExpression" ? callee.object : callee;
  if (base.type !== "Identifier") return undefined;
  if (base.name === "describe") return { kind: "describe", table };
  if (base.name === "it" || base.name === "test") return { kind: "test", table };
  return undefined;
}

function expectCall(node) {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression" || node.callee.computed) return undefined;
  let object = node.callee.object;
  while (object.type === "MemberExpression" && !object.computed && object.property.name === "not") object = object.object;
  if (object.type !== "CallExpression" || object.callee.type !== "Identifier" || object.callee.name !== "expect") return undefined;
  return { actual: object.arguments[0], matcher: node.callee.property.name, expected: node.arguments[0] };
}

function tautology(node, source, imported) {
  const call = expectCall(node);
  if (!call?.actual) return undefined;
  const actual = unwrap(call.actual);
  if (SNAPSHOT_MATCHERS.has(call.matcher)) return "snapshot";
  if (isConstant(actual)) return "literalActual";
  if (!EQUALITY_MATCHERS.has(call.matcher) || !call.expected) return undefined;
  const expected = unwrap(call.expected);
  if (source.slice(actual.start, actual.end) === source.slice(expected.start, expected.end)) return "sameValue";
  if (actual.type === "Identifier" && /^[A-Z][A-Z0-9_]*$/.test(actual.name) && imported.has(actual.name) && isConstant(expected)) {
    return "constant";
  }
  return undefined;
}

function shapeProblems(program, source) {
  const problems = [];
  const imported = new Set();
  const tables = new Map();
  for (const statement of program.body) {
    if (statement.type === "ImportDeclaration") for (const specifier of statement.specifiers) imported.add(specifier.local.name);
  }
  for (const node of walk(program)) {
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.init) tables.set(node.id.name, unwrap(node.init));
  }
  let fileTests = 0;
  function visit(node, depth, block) {
    if (!node || typeof node.type !== "string") return;
    const call = testCall(node);
    if (call) {
      let table = unwrap(call.table);
      if (table?.type === "Identifier") table = tables.get(table.name);
      if (table?.type === "ArrayExpression" && table.elements.length > LIMITS.eachRows) {
        problems.push({ node, messageId: "eachRows", data: { rows: table.elements.length, max: LIMITS.eachRows } });
      }
      if (call.kind === "test") {
        fileTests += 1;
        if (block) block.tests += 1;
        if (fileTests === LIMITS.testsPerFile + 1) problems.push({ node, messageId: "testsPerFile", data: { max: LIMITS.testsPerFile } });
        if (block && block.tests === LIMITS.testsPerDescribe + 1) {
          problems.push({ node, messageId: "testsPerDescribe", data: { max: LIMITS.testsPerDescribe } });
        }
      } else {
        if (depth + 1 > LIMITS.describeDepth) problems.push({ node, messageId: "describeDepth", data: { max: LIMITS.describeDepth } });
        const inner = { tests: 0 };
        for (const argument of node.arguments) visit(argument, depth + 1, inner);
        return;
      }
    }
    const kind = tautology(node, source, imported);
    if (kind) problems.push({ node, messageId: kind });
    for (const [key, value] of Object.entries(node)) {
      if (key === "loc" || key.endsWith("Comments")) continue;
      if (Array.isArray(value)) for (const child of value) visit(child, depth, block);
      else if (value && typeof value === "object") visit(value, depth, block);
    }
  }
  visit(program, 0, undefined);
  return problems;
}

function isSleep(node) {
  if (node.type !== "NewExpression" || node.callee.type !== "Identifier" || node.callee.name !== "Promise") return false;
  for (const inner of walk(node.arguments[0])) {
    if (inner.type !== "CallExpression" || inner.callee.type !== "Identifier" || inner.callee.name !== "setTimeout") continue;
    const delay = inner.arguments[1];
    if (!(delay?.type === "NumericLiteral" && delay.value === 0)) return true;
  }
  return false;
}

export const testRulesRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Keep tests deterministic, faking only the outside world, and free of low-value shapes. See docs/architecture.md#test-rules.",
    },
    schema: [],
    messages: {
      mock: "vi.mock is banned. Fake only the outside world (upstream fetch, clock, geolocation, storage). See docs/architecture.md#test-rules.",
      timing: "Measure speed in a *.bench.ts file (pnpm bench), not in tests.",
      only: "{{name}} is banned. Don't commit focused tests.",
      sleep:
        "Real-time sleeps are banned in tests. Use the injected clock, fake timers, or wait for a visible result (findBy*, vi.waitFor).",
      snapshot: "Snapshot tests are banned. Assert what the caller sees. See docs/architecture.md#test-rules.",
      literalActual: "expect() on a literal tests nothing. Put the value under test inside expect().",
      sameValue: "This assertion compares a value with itself and can't fail.",
      constant:
        "Don't restate an imported constant. Test the behaviour that uses it. See docs/architecture.md#test-rules.",
      eachRows:
        "This table has {{rows}} rows (max {{max}}). Keep one or two cases per code path. See docs/architecture.md#test-rules.",
      testsPerFile:
        "More than {{max}} tests in one file. Merge or delete near-duplicates. See docs/architecture.md#test-rules.",
      testsPerDescribe:
        "More than {{max}} tests in one describe block. Merge or delete near-duplicates. See docs/architecture.md#test-rules.",
      describeDepth: "describe blocks nest deeper than {{max}} levels.",
    },
  },
  create(context) {
    return {
      Program() {
        const ast = parse(context.sourceCode.text, {
          sourceType: "unambiguous",
          allowReturnOutsideFunction: true,
          allowImportExportEverywhere: true,
          plugins: babelPlugins(context.filename),
        });
        for (const { node, messageId, data } of shapeProblems(ast.program, context.sourceCode.text)) {
          context.report({
            loc: {
              start: { line: node.loc.start.line, column: node.loc.start.column },
              end: { line: node.loc.end.line, column: node.loc.end.column },
            },
            messageId,
            data,
          });
        }
        for (const node of walk(ast.program)) {
          const name = memberName(node);
          const messageId = name ? BANNED_MEMBERS[name] : isSleep(node) ? "sleep" : undefined;
          if (!messageId) continue;
          context.report({
            loc: {
              start: { line: node.loc.start.line, column: node.loc.start.column },
              end: { line: node.loc.end.line, column: node.loc.end.column },
            },
            messageId,
            data: { name },
          });
        }
      },
    };
  },
};
