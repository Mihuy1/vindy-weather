import { noCommentsPlugin } from "./eslint/no-comments.mjs";
import { noEffectsRule } from "./eslint/no-effects.mjs";
import { testRulesRule } from "./eslint/test-rules.mjs";
import { tsCommentParser } from "./eslint/ts-comment-parser.mjs";

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dist-worker/**",
      "**/.claude/**",
      ".github/modernize/**",
      "packages/core/fixtures/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    languageOptions: {
      parser: tsCommentParser,
      ecmaVersion: "latest",
      sourceType: "module",
    },
    plugins: {
      vindy: { rules: { ...noCommentsPlugin.rules, "no-effects": noEffectsRule, "test-rules": testRulesRule } },
    },
    rules: {
      "vindy/no-comments": ["error", { ratchetPath: "eslint/comment-ratchet.json" }],
    },
  },
  {
    files: ["**/*.test.{ts,tsx}", "**/test/**/*.{ts,tsx}"],
    rules: {
      "vindy/test-rules": "error",
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    rules: {
      "vindy/no-effects": "error",
    },
  },
];
