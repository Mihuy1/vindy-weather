import { noCommentsPlugin } from "./eslint/no-comments.mjs";
import { tsCommentParser } from "./eslint/ts-comment-parser.mjs";

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dist-worker/**",
      "**/.claude/**",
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
      vindy: noCommentsPlugin,
    },
    rules: {
      "vindy/no-comments": ["error", { ratchetPath: "eslint/comment-ratchet.json" }],
    },
  },
];
