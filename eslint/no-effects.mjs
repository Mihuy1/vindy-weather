import { parse } from "@babel/parser";

const BANNED = new Set(["useEffect", "useLayoutEffect"]);

export function babelPlugins(filePath) {
  const plugins = [];
  if (/\.([cm]?ts|tsx)$/.test(filePath)) plugins.push("typescript");
  if (/\.(tsx|jsx)$/.test(filePath)) plugins.push("jsx");
  return plugins;
}

function bannedName(node) {
  if (node.type === "Identifier" && BANNED.has(node.name)) return node.name;
  if (node.type === "StringLiteral" && BANNED.has(node.value)) return node.value;
  return undefined;
}

export function* walk(node) {
  if (!node || typeof node.type !== "string") return;
  yield node;
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "leadingComments" || key === "trailingComments" || key === "innerComments") continue;
    if (Array.isArray(value)) {
      for (const child of value) yield* walk(child);
    } else if (value && typeof value === "object") {
      yield* walk(value);
    }
  }
}

export const noEffectsRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Ban useEffect and useLayoutEffect in the web app.",
    },
    schema: [],
    messages: {
      bannedEffect:
        "{{name}} is banned in apps/web. Use TanStack Query for server data, useSyncExternalStore for browser state and stores, event handlers for user actions, ref callbacks for DOM setup, or module-level code for one-time startup.",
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
        const reported = new Set();
        for (const node of walk(ast.program)) {
          const name = bannedName(node);
          if (!name || reported.has(node.start)) continue;
          reported.add(node.start);
          context.report({
            loc: {
              start: { line: node.loc.start.line, column: node.loc.start.column },
              end: { line: node.loc.end.line, column: node.loc.end.column },
            },
            messageId: "bannedEffect",
            data: { name },
          });
        }
      },
    };
  },
};

export const noEffectsPlugin = {
  rules: {
    "no-effects": noEffectsRule,
  },
};
