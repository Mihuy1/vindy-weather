import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { isBannedComment } from "./no-comments.mjs";

const cwd = process.cwd();
const ratchetFile = path.resolve(cwd, "eslint/comment-ratchet.json");
const bootstrap = process.argv.includes("--bootstrap");

function readExistingRatchet() {
  try {
    return JSON.parse(readFileSync(ratchetFile, "utf8"));
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") return {};
    throw err;
  }
}

const existing = readExistingRatchet();
const counts = new Map();

const counterPlugin = {
  rules: {
    "count-comments": {
      meta: { type: "problem", schema: [] },
      create(context) {
        const relPath = path.relative(cwd, context.filename).split(path.sep).join("/");
        return {
          Program() {
            const comments = context.sourceCode.getAllComments().filter(isBannedComment);
            counts.set(relPath, comments.length);
          },
        };
      },
    },
  },
};

const { default: baseConfig } = await import(path.resolve(cwd, "eslint.config.mjs"));
const eslint = new ESLint({
  cwd,
  overrideConfigFile: true,
  overrideConfig: [
    ...baseConfig.map((entry) => {
      if (!entry.rules) return entry;
      return {
        ...entry,
        plugins: { ...entry.plugins, counter: counterPlugin },
        rules: { "counter/count-comments": "warn" },
      };
    }),
  ],
});

await eslint.lintFiles(["."]);

const next = {};
for (const relPath of [...counts.keys()].sort()) {
  const actual = counts.get(relPath) ?? 0;
  if (actual === 0) continue;
  const prev = typeof existing[relPath] === "number" ? existing[relPath] : 0;
  if (bootstrap) {
    next[relPath] = actual;
  } else if (actual <= prev) {
    next[relPath] = actual;
  } else {
    next[relPath] = prev;
  }
}

const cleaned = Object.fromEntries(Object.entries(next).filter(([, count]) => count > 0));
writeFileSync(ratchetFile, `${JSON.stringify(cleaned, null, 2)}\n`);
console.log(`Updated ${path.relative(cwd, ratchetFile)} (${Object.keys(cleaned).length} files with remaining comments).`);
