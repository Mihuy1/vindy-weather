import { parse } from "@babel/parser";

function commentType(babelType) {
  return babelType === "CommentBlock" ? "Block" : "Line";
}

export const tsCommentParser = {
  meta: {
    name: "vindy-ts-comment-parser",
    version: "1.0.0",
  },
  parseForESLint(code, options = {}) {
    const filePath = options.filePath ?? "";
    const isTs = /\.([cm]?ts|tsx)$/.test(filePath);
    const isJsx = /\.(tsx|jsx)$/.test(filePath);
    const plugins = [];
    if (isTs) plugins.push("typescript");
    if (isJsx) plugins.push("jsx");

    const parsed = parse(code, {
      sourceType: "unambiguous",
      allowReturnOutsideFunction: true,
      allowImportExportEverywhere: true,
      plugins,
    });

    const comments = (parsed.comments ?? []).map((c) => ({
      type: commentType(c.type),
      value: c.value,
      range: [c.start, c.end],
      loc: {
        start: { line: c.loc.start.line, column: c.loc.start.column },
        end: { line: c.loc.end.line, column: c.loc.end.column },
      },
    }));

    const lines = code.split(/\r?\n/);
    const lastLine = lines.length;
    const lastColumn = lines[lines.length - 1]?.length ?? 0;

    return {
      ast: {
        type: "Program",
        sourceType: "module",
        body: [],
        tokens: [],
        comments,
        range: [0, code.length],
        loc: {
          start: { line: 1, column: 0 },
          end: { line: lastLine, column: lastColumn },
        },
      },
    };
  },
};
