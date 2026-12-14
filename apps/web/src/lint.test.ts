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

describe("low-value test shapes", () => {
  const tests = (count: number) => Array.from({ length: count }, (_, i) => `it("t${i}", () => {});`).join("\n");
  const rows = (count: number) => Array.from({ length: count }, (_, i) => `[${i}]`).join(", ");

  it.each([
    ["a snapshot", 'it("x", () => { expect(render()).toMatchSnapshot(); });\n'],
    ["expect on a literal", 'it("x", () => { expect(5).toBe(five()); });\n'],
    ["a value compared with itself", 'it("x", () => { expect(a.b).toEqual(a.b); });\n'],
    ["an imported constant restated", 'import { CRON } from "./cron.ts";\nit("x", () => { expect(CRON).toBe("0 17 * * *"); });\n'],
    ["an it.each table over the row cap", `it.each([${rows(11)}])("x %s", () => {});\n`],
    ["too many tests in a describe block", `describe("d", () => {\n${tests(16)}\n});\n`],
    ["too many tests in a file", `${tests(31)}\n`],
    ["describe blocks nested too deep", 'describe("a", () => { describe("b", () => { describe("c", () => {}); }); });\n'],
  ])("bans %s", async (_case, code) => {
    expect(await lint(code, "apps/api/src/probe.test.ts")).toContain("vindy/test-rules");
  });

  it("allows checking several results at once and comparing a constant with a computed value", async () => {
    const code =
      'import { MAX } from "./x.ts";\nit("x", () => { expect([a.status, b.status]).toEqual([200, 200]); expect(MAX).toBe(limit()); });\n';
    expect(await lint(code, "apps/api/src/probe.test.ts")).toEqual([]);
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

describe("low-value test shapes", () => {
  const tests = (count: number) => Array.from({ length: count }, (_, i) => `it("t${i}", () => {});`).join("\n");
  const rows = (count: number) => Array.from({ length: count }, (_, i) => `[${i}]`).join(", ");

  it.each([
    ["a snapshot", 'it("x", () => { expect(render()).toMatchSnapshot(); });\n'],
    ["expect on a literal", 'it("x", () => { expect(5).toBe(five()); });\n'],
    ["a value compared with itself", 'it("x", () => { expect(a.b).toEqual(a.b); });\n'],
    ["an imported constant restated", 'import { CRON } from "./cron.ts";\nit("x", () => { expect(CRON).toBe("0 17 * * *"); });\n'],
    ["an it.each table over the row cap", `it.each([${rows(11)}])("x %s", () => {});\n`],
    ["too many tests in a describe block", `describe("d", () => {\n${tests(16)}\n});\n`],
    ["too many tests in a file", `${tests(31)}\n`],
    ["describe blocks nested too deep", 'describe("a", () => { describe("b", () => { describe("c", () => {}); }); });\n'],
  ])("bans %s", async (_case, code) => {
    expect(await lint(code, "apps/api/src/probe.test.ts")).toContain("vindy/test-rules");
  });

  it("allows checking several results at once and comparing a constant with a computed value", async () => {
    const code =
      'import { MAX } from "./x.ts";\nit("x", () => { expect([a.status, b.status]).toEqual([200, 200]); expect(MAX).toBe(limit()); });\n';
    expect(await lint(code, "apps/api/src/probe.test.ts")).toEqual([]);
  });
});
