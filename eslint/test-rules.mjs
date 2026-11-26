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
      description: "Keep tests deterministic and faking only the outside world. See docs/architecture.md#test-rules.",
    },
    schema: [],
    messages: {
      mock: "vi.mock is banned. Fake only the outside world (upstream fetch, clock, geolocation, storage). See docs/architecture.md#test-rules.",
      timing: "Measure speed in a *.bench.ts file (pnpm bench), not in tests.",
      only: "{{name}} is banned. Don't commit focused tests.",
      sleep:
        "Real-time sleeps are banned in tests. Use the injected clock, fake timers, or wait for a visible result (findBy*, vi.waitFor).",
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
