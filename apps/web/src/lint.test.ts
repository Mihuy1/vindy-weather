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
  ])("bans %s", async (_case, code) => {
    expect(await lint(code, "apps/web/src/Probe.tsx")).toContain("vindy/no-effects");
  });

});

describe("test rules", () => {
  it.each([
    ["vi.mock", 'import { vi } from "vitest";\nvi.mock("./app.ts");\n'],
    ["a focused test", 'it.only("x", () => {});\n'],
    ["a real-time sleep", "await new Promise((resolve) => setTimeout(resolve, 10));\n"],
  ])("bans %s in test files", async (_case, code) => {
    expect(await lint(code, "apps/api/src/probe.test.ts")).toContain("vindy/test-rules");
  });

  it("allows yielding to the event loop with a zero delay", async () => {
    expect(await lint("await new Promise((resolve) => setTimeout(resolve, 0));\n", "apps/api/src/probe.test.ts")).toEqual([]);
  });

});
