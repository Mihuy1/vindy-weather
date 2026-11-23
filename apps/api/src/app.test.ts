import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";

describe("app", () => {
  it("answers the health check", async () => {
    const res = await createApp({ contact: "test@example.com" }).request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("readConfig", () => {
  it("refuses to run without CONTACT", () => {
    expect(() => readConfig({})).toThrow(/CONTACT/);
    expect(() => readConfig({ CONTACT: "  " })).toThrow(/CONTACT/);
  });
});
