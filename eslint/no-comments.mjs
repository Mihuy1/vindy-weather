import { readFileSync } from "node:fs";
import path from "node:path";

const DIRECTIVE_PATTERN = /^\/\s*<reference\b/;

export function isBannedComment(comment) {
  if (comment.type === "Shebang") return false;
  if (comment.type === "Line" && DIRECTIVE_PATTERN.test(comment.value)) return false;
  return true;
}

function loadRatchet(ratchetFile) {
  try {
    return JSON.parse(readFileSync(ratchetFile, "utf8"));
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") return {};
    throw err;
  }
}

export const noCommentsRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Ban comments from the codebase using a per-file ratchet baseline.",
    },
    schema: [
      {
        type: "object",
        properties: {
          ratchetPath: { type: "string" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      bannedComment:
        "Comments are banned (found {{actual}}, ratchet budget {{budget}}). Categorize and delete it using the delete-comment skill.",
      tightenRatchet:
        "Comment count dropped from {{budget}} to {{actual}} in {{file}}. Run `pnpm lint:ratchet:update` to tighten the ratchet.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const cwd = context.cwd;
    const ratchetFile = path.resolve(cwd, options.ratchetPath ?? "eslint/comment-ratchet.json");
    const filename = context.filename;
    const relPath = path.relative(cwd, filename).split(path.sep).join("/");

    return {
      Program(node) {
        const ratchet = loadRatchet(ratchetFile);
        const budget = typeof ratchet[relPath] === "number" ? ratchet[relPath] : 0;
        const comments = context.sourceCode.getAllComments().filter(isBannedComment);

        if (comments.length > budget) {
          const offending = budget === 0 ? comments : comments.slice(budget);
          for (const comment of offending) {
            context.report({
              loc: comment.loc,
              messageId: "bannedComment",
              data: {
                actual: String(comments.length),
                budget: String(budget),
              },
            });
          }
          return;
        }

        if (comments.length < budget) {
          context.report({
            node,
            loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
            messageId: "tightenRatchet",
            data: {
              budget: String(budget),
              actual: String(comments.length),
              file: relPath,
            },
          });
        }
      },
    };
  },
};

export const noCommentsPlugin = {
  rules: {
    "no-comments": noCommentsRule,
  },
};
