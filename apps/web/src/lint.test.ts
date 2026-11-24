import { ESLint } from "eslint";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..") + path.sep;

async function lint(code: string, filePath: string) {
  const eslint = new ESLint({ cwd: repoRoot });
  const [result] = await eslint.lintText(code, { filePath: `${repoRoot}${filePath}` });
  return result!.messages.map((message) => message.ruleId);
}

describe("no Effects in the web app", () => {
  it.each([
    ["an imported useEffect", 'import { useEffect } from "react";\nuseEffect(() => {}, []);\n'],
    ["useLayoutEffect through the namespace", 'import * as React from "react";\nReact.useLayoutEffect(() => {});\n'],
    ["an aliased import", 'import { useEffect as run } from "react";\nrun(() => {});\n'],
  ])("bans %s", async (_case, code) => {
    expect(await lint(code, "apps/web/src/Probe.tsx")).toContain("vindy/no-effects");
  });

  it("allows other hooks", async () => {
    expect(await lint('import { useState } from "react";\nuseState(0);\n', "apps/web/src/Probe.tsx")).toEqual([]);
  });

  it("applies only to the web app", async () => {
    expect(await lint('import { useEffect } from "react";\n', "apps/api/src/probe.ts")).toEqual([]);
  });
});
