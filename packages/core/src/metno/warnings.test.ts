import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FetchContext } from "../types.ts";
import { metnoWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/metno-warnings/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, dir), "utf8");

const COASTAL_WATERS = fixture("coastal-waters.json");
const LAND = fixture("land.json");
const OSLO_META = JSON.parse(fixture("oslo.meta.json")) as { recordedAt: string; headers: { expires: string } };
const RECORDED_AT = new Date(OSLO_META.recordedAt);

const GALE_ID = "2.49.0.1.578.0.20261126083856.053";
const GALE_CAP = fixture(`cap/${GALE_ID}.xml`);

const ICE_ID = "2.49.0.1.578.0.20261212100707.053";
const SNOW_ID = "2.49.0.1.578.0.20261211075153.008";
const CAPS: Readonly<Record<string, string>> = {
  [GALE_ID]: GALE_CAP,
  [ICE_ID]: fixture(`cap/${ICE_ID}.xml`),
  [SNOW_ID]: fixture(`cap/${SNOW_ID}.xml`),
};

const COAST = { lat: 60.9, lon: 4.65 };

interface Upstream {
  body?: string;
  status?: number;
  expires?: string;
  now?: Date;
  cap?: string | (() => Promise<Response>);
}

function context({ body = LAND, status = 200, expires, now = RECORDED_AT, cap }: Upstream = {}) {
  const calls: { url: string; headers: Headers }[] = [];
  const ctx: FetchContext = {
    fetch: async (input, init) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.includes("current.json")) {
        return new Response(body, { status, headers: expires ? { Expires: expires } : {} });
      }
      const capId = new URL(url).searchParams.get("cap");
      if (capId !== null) {
        if (cap !== undefined) return typeof cap === "string" ? new Response(cap, { status: 200 }) : cap();
        const saved = CAPS[capId];
        if (saved !== undefined) return new Response(saved, { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    },
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => now,
  };
  return { ctx, calls };
}

describe("MET Norway warnings", () => {

  it("leaves out marine warnings, without asking for their CAP alerts", async () => {
    const { ctx, calls } = context({ body: COASTAL_WATERS });
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, ctx);
    expect(warnings).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each(["Orange", "Red"])("takes the %s warning level from the risk matrix colour", async (colour) => {
    const body = LAND.replace('"riskMatrixColor":"Yellow"', `"riskMatrixColor":"${colour}"`);
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, context({ body }).ctx);
    expect(warnings[0]!.level).toBe(colour.toLowerCase());
  });

  it("drops a cancelled warning", async () => {
    const body = LAND.replace('"type":"Update"', '"type":"Cancel"');
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, context({ body }).ctx);
    expect(warnings).toEqual([]);
  });

  it("leaves out ends when MET Norway sends a null interval end (until further notice)", async () => {
    const body = LAND.replace('"2026-11-27T10:00:00+00:00"', "null");
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, context({ body }).ctx);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toHaveProperty("ends");
  });
});

describe("MET Norway warnings: failures", () => {
  it.each([
    ["an HTML error page", { body: "<html><body>Bad gateway</body></html>" }],
    ["an unknown colour", { body: LAND.replace('"riskMatrixColor":"Yellow"', '"riskMatrixColor":"Purple"') }],
    ["an error status", { status: 503, body: "Service Unavailable" }],
    ["a CAP alert without a sent time", { cap: GALE_CAP.replace(/<sent>.*<\/sent>/, "") }],
    ["a CAP alert that can't be fetched", { cap: () => Promise.reject(new TypeError("fetch failed")) }],
  ])("throws SourceUnavailableError for %s", async (_case, upstream: Upstream) => {
    await expect(metnoWarnings.fetchWarnings(COAST, context(upstream).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "metno",
    });
  });

});
