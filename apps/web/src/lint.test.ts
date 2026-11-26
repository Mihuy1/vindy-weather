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

describe("test rules", () => {
  it.each([
    ["vi.mock", 'import { vi } from "vitest";\nvi.mock("./app.ts");\n'],
    ["performance.now", "const start = performance.now();\n"],
    ["a focused test", 'it.only("x", () => {});\n'],
    ["a focused describe", 'describe.only("x", () => {});\n'],
    ["a real-time sleep", "await new Promise((resolve) => setTimeout(resolve, 10));\n"],
  ])("bans %s in test files", async (_case, code) => {
    expect(await lint(code, "apps/api/src/probe.test.ts")).toContain("vindy/test-rules");
  });

  it("allows yielding to the event loop with a zero delay", async () => {
    expect(await lint("await new Promise((resolve) => setTimeout(resolve, 0));\n", "apps/api/src/probe.test.ts")).toEqual([]);
  });

  it("applies only to test files", async () => {
    expect(await lint("const start = performance.now();\n", "packages/core/src/probe.bench.ts")).toEqual([]);
  });
});
