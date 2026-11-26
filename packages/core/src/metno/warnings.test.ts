import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import type { FetchContext } from "../types.ts";
import { WARNINGS_MAX_AGE } from "../warnings.ts";
import { metnoWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/metno-warnings/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, dir), "utf8");

const OSLO = fixture("oslo.json");
const COASTAL_WATERS = fixture("coastal-waters.json");
const LAND = fixture("land.json");
const OSLO_META = JSON.parse(fixture("oslo.meta.json")) as { recordedAt: string; headers: { expires: string } };
const RECORDED_AT = new Date(OSLO_META.recordedAt);

const GALE_ID = "2.49.0.1.578.0.20261126083856.053";
const GALE_CAP = fixture(`cap/${GALE_ID}.xml`);
const CAP_URL = `https://api.met.no/weatherapi/metalerts/2.0/current?cap=${GALE_ID}`;

const OSLO_COORDINATES = { lat: 59.9139, lon: 10.7522 };
const COAST = { lat: 60.9, lon: 4.65 };

interface Upstream {
  body?: string;
  status?: number;
  expires?: string;
  cap?: string | (() => Promise<Response>);
}

function context({ body = LAND, status = 200, expires, cap = GALE_CAP }: Upstream = {}) {
  const calls: { url: string; headers: Headers }[] = [];
  const ctx: FetchContext = {
    fetch: async (input, init) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.includes("current.json")) {
        return new Response(body, { status, headers: expires ? { Expires: expires } : {} });
      }
      if (url === CAP_URL) return typeof cap === "string" ? new Response(cap, { status: 200 }) : cap();
      return new Response("Not Found", { status: 404 });
    },
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => RECORDED_AT,
  };
  return { ctx, calls };
}

describe("MET Norway warnings", () => {
  it("asks about the rounded coordinates in English with the operator's User-Agent", async () => {
    const { ctx, calls } = context({ body: OSLO });
    await metnoWarnings.fetchWarnings({ lat: 59.91394, lon: 10.75216 }, ctx);
    expect(calls.map((call) => call.url)).toEqual([
      "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=59.9139&lon=10.7522&lang=en",
    ]);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
  });

  it("returns no warnings for a place with none", async () => {
    const result = await metnoWarnings.fetchWarnings(OSLO_COORDINATES, context({ body: OSLO }).ctx);
    expect(result).toMatchObject({ source: "metno", fetchedAt: RECORDED_AT.toISOString(), warnings: [] });
  });

  it("expires at MET Norway's Expires when it comes before WARNINGS_MAX_AGE", async () => {
    const expires = OSLO_META.headers.expires;
    const result = await metnoWarnings.fetchWarnings(OSLO_COORDINATES, context({ body: OSLO, expires }).ctx);
    expect(result.expiresAt).toBe(new Date(expires).toISOString());
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBeLessThan(WARNINGS_MAX_AGE);
  });

  it("expires WARNINGS_MAX_AGE after fetching when MET Norway's Expires is later", async () => {
    const expires = new Date(RECORDED_AT.getTime() + 2 * WARNINGS_MAX_AGE).toUTCString();
    const result = await metnoWarnings.fetchWarnings(OSLO_COORDINATES, context({ body: OSLO, expires }).ctx);
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBe(WARNINGS_MAX_AGE);
  });

  it("returns a land warning in English, issued and replacing as its CAP alert says", async () => {
    const { ctx, calls } = context();
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, ctx);
    expect(calls.map((call) => call.url)).toContain(CAP_URL);
    expect(calls.find((call) => call.url === CAP_URL)!.headers.get("User-Agent")).toBe(
      "VindyWeather/0.0 (test@example.com)",
    );
    expect(warnings).toEqual([
      {
        id: GALE_ID,
        replaces: ["2.49.0.1.578.0.20261126072210.063"],
        event: "Gale",
        level: "yellow",
        onset: "2026-11-27T01:00:00.000Z",
        ends: "2026-11-27T10:00:00.000Z",
        issued: "2026-11-26T08:39:06.000Z",
        area: "Fedje - Maaloey",
        description: "From early Friday morning southeast near gale force 7, Friday morning increasing to gale force 8.",
        instruction: "Do not go out in a small boat: High risk of dangerous situations when in a small boat at sea.",
        web: "https://www.met.no/vaer-og-klima/ekstremvaervarsler-og-andre-farevarsler/vaerfenomener-som-kan-gi-farevarsel-fra-met/kuling-stormvarsel-for-kyst-og-naere-fiskebanker",
      },
    ]);
  });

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
    ["a garbled time", { body: LAND.replace('"2026-11-27T01:00:00+00:00"', '"Friday"') }],
    ["an error status", { status: 503, body: "Service Unavailable" }],
    ["a CAP alert without a sent time", { cap: GALE_CAP.replace(/<sent>.*<\/sent>/, "") }],
    ["a CAP alert that can't be fetched", { cap: () => Promise.reject(new TypeError("fetch failed")) }],
  ])("throws SourceUnavailableError for %s", async (_case, upstream: Upstream) => {
    await expect(metnoWarnings.fetchWarnings(COAST, context(upstream).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "metno",
    });
  });

  it("throws SourceUnavailableError when MET Norway can't be reached", async () => {
    const ctx: FetchContext = {
      fetch: () => Promise.reject(new TypeError("fetch failed")),
      userAgent: "VindyWeather/0.0 (test@example.com)",
      now: () => RECORDED_AT,
    };
    await expect(metnoWarnings.fetchWarnings(COAST, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
