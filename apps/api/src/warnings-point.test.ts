import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WARNINGS_MAX_AGE } from "@vindy/core";
import { createApp, type ErrorBody, type WarningsResponse } from "./app.ts";

const config = { contact: "test@example.com" };
const fixtures = new URL("../../../packages/core/fixtures/", import.meta.url);
const fixture = (path: string) => readFileSync(new URL(path, fixtures), "utf8");

const MET_LAND = fixture("metno-warnings/land.json");
const MET_KRISTIANSAND_NO = fixture("metno-warnings/kristiansand.no.json");
const MET_KRISTIANSAND_EN = fixture("metno-warnings/kristiansand.en.json");
const MET_GALE_ID = "2.49.0.1.578.0.20261126083856.053";
const MET_ICE_ID = "2.49.0.1.578.0.20261212100707.053";
const MET_SNOW_ID = "2.49.0.1.578.0.20261211075153.008";
const MET_CAPS: Readonly<Record<string, string>> = {
  [MET_GALE_ID]: fixture(`metno-warnings/cap/${MET_GALE_ID}.xml`),
  [MET_ICE_ID]: fixture(`metno-warnings/cap/${MET_ICE_ID}.xml`),
  [MET_SNOW_ID]: fixture(`metno-warnings/cap/${MET_SNOW_ID}.xml`),
};
const MET_META = JSON.parse(fixture("metno-warnings/coastal-waters.meta.json")) as {
  recordedAt: string;
  headers: { expires: string };
};
const MET_KRISTIANSAND_RECORDED_AT = new Date(
  (JSON.parse(fixture("metno-warnings/kristiansand.no.meta.json")) as { recordedAt: string }).recordedAt,
);
const NWS_ANNAPOLIS = fixture("nws-warnings/annapolis.json");
const NWS_RECORDED_AT = new Date(
  (JSON.parse(fixture("nws-warnings/annapolis.meta.json")) as { recordedAt: string }).recordedAt,
);
const MET_RECORDED_AT = new Date(MET_META.recordedAt);
const DWD_OBERSTAUFEN = fixture("brightsky-warnings/severe.oberstaufen.json");
const DWD_RECORDED_AT = new Date(
  (JSON.parse(fixture("brightsky-warnings/severe.oberstaufen.meta.json")) as { recordedAt: string }).recordedAt,
);

const NORWAY_COAST = { country: "NO", lat: "60.90003", lon: "4.64998" };
const KRISTIANSAND = { country: "NO", lat: "58.1467", lon: "7.9956" };
const ANNAPOLIS = { country: "US", lat: "38.97841", lon: "-76.49219" };
const OBERSTAUFEN = { country: "DE", lat: "47.55571", lon: "10.02238" };

interface Upstream {
  status?: number;
  expires?: string;
  down?: boolean;
}

function upstream({ status = 200, expires, down = false }: Upstream = {}) {
  const calls: { url: string; userAgent: string | null }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, userAgent: new Headers(init?.headers).get("User-Agent") });
    if (down) throw new TypeError("fetch failed");
    const headers: Record<string, string> = expires ? { Expires: expires } : {};
    if (url.startsWith("https://api.met.no/weatherapi/metalerts/2.0/current.json")) {
      const parsed = new URL(url);
      if (parsed.searchParams.get("lat") === KRISTIANSAND.lat) {
        const body = parsed.searchParams.get("lang") === "no" ? MET_KRISTIANSAND_NO : MET_KRISTIANSAND_EN;
        return new Response(body, { status, headers });
      }
      return new Response(MET_LAND, { status, headers });
    }
    if (url.startsWith("https://api.met.no/weatherapi/metalerts/2.0/current?")) {
      const cap = MET_CAPS[new URL(url).searchParams.get("cap") ?? ""];
      if (cap !== undefined) return new Response(cap, { status: 200 });
    }
    if (url.startsWith("https://api.weather.gov/alerts/active")) return new Response(NWS_ANNAPOLIS, { status, headers });
    if (url.startsWith("https://api.brightsky.dev/alerts")) return new Response(DWD_OBERSTAUFEN, { status, headers });
    return new Response("Not Found", { status: 404 });
  };
  return { fetch, calls, alertCalls: () => calls.filter((call) => !call.url.includes("cap=")) };
}

function clock(start: Date) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

function warningsPath(query: Record<string, string>): string {
  return `/api/warnings?${new URLSearchParams(query)}`;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/warnings: MET Norway", () => {
  it("returns MET Norway's warnings for a Norwegian place, in English, at the rounded coordinates", async () => {
    const { fetch, calls } = upstream();
    const app = createApp({ config, fetch, now: () => MET_RECORDED_AT });
    const res = await app.request(warningsPath(NORWAY_COAST));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      source: "metno",
      fetchedAt: MET_RECORDED_AT.toISOString(),
      warnings: [
        {
          id: MET_GALE_ID,
          replaces: ["2.49.0.1.578.0.20261126072210.063"],
          event: "Gale",
          level: "yellow",
          onset: "2026-11-27T01:00:00.000Z",
          ends: "2026-11-27T10:00:00.000Z",
          issued: "2026-11-26T08:39:06.000Z",
          area: "Fedje - Maaloey",
          description:
            "From early Friday morning southeast near gale force 7, Friday morning increasing to gale force 8.",
          instruction: "Do not go out in a small boat: High risk of dangerous situations when in a small boat at sea.",
          web: "https://www.met.no/vaer-og-klima/ekstremvaervarsler-og-andre-farevarsler/vaerfenomener-som-kan-gi-farevarsel-fra-met/kuling-stormvarsel-for-kyst-og-naere-fiskebanker",
        },
      ],
    } satisfies WarningsResponse);
    expect(calls[0]).toEqual({
      url: "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=60.9&lon=4.65&lang=en",
      userAgent: "VindyWeather/0.0 (test@example.com)",
    });
  });

  it("asks MET Norway again once its own Expires has passed, before WARNINGS_MAX_AGE", async () => {
    const expires = MET_META.headers.expires;
    const untilExpires = Date.parse(expires) - MET_RECORDED_AT.getTime();
    expect(untilExpires).toBeLessThan(WARNINGS_MAX_AGE);
    const { fetch, alertCalls } = upstream({ expires });
    const { now, advance } = clock(MET_RECORDED_AT);
    const app = createApp({ config, fetch, now });

    await app.request(warningsPath(NORWAY_COAST));
    advance(untilExpires - 1);
    await app.request(warningsPath({ ...NORWAY_COAST, lat: "60.9", lon: "4.65" }));
    expect(alertCalls()).toHaveLength(1);

    advance(1);
    await app.request(warningsPath(NORWAY_COAST));
    expect(alertCalls()).toHaveLength(2);
  });

  it("sends lang=no for nb and lang=en for other UI languages, caching Norwegian and English separately", async () => {
    const { fetch, alertCalls } = upstream();
    const app = createApp({ config, fetch, now: () => MET_KRISTIANSAND_RECORDED_AT });

    const nbRes = await app.request(warningsPath({ ...KRISTIANSAND, lang: "nb" }));
    const enRes = await app.request(warningsPath({ ...KRISTIANSAND, lang: "en" }));
    const fiRes = await app.request(warningsPath({ ...KRISTIANSAND, lang: "fi" }));
    const nbAgain = await app.request(warningsPath({ ...KRISTIANSAND, lang: "nb" }));
    expect([nbRes.status, enRes.status, fiRes.status, nbAgain.status]).toEqual([200, 200, 200, 200]);

    const nb = (await nbRes.json()) as WarningsResponse;
    const en = (await enRes.json()) as WarningsResponse;
    const fi = (await fiRes.json()) as WarningsResponse;
    expect(nb.warnings.map((w) => [w.event, w.area])).toEqual([
      ["Snø", "Deler av Agder"],
      ["Is", "Deler av Agder"],
    ]);
    expect(en.warnings.map((w) => [w.event, w.area])).toEqual([
      ["Snow", "Parts of Agder"],
      ["Ice", "Parts of Agder"],
    ]);
    expect(fi.warnings).toEqual(en.warnings);
    expect(alertCalls().map((call) => call.url)).toEqual([
      "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=58.1467&lon=7.9956&lang=no",
      "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=58.1467&lon=7.9956&lang=en",
    ]);
  });

  it("answers 502 with the source when MET Norway is down", async () => {
    const app = createApp({ config, fetch: upstream({ status: 503 }).fetch, now: () => MET_RECORDED_AT });
    const res = await app.request(warningsPath(NORWAY_COAST));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "MET Norway isn't responding", source: "metno" } satisfies ErrorBody);
  });
});

describe("GET /api/warnings: NWS", () => {
  it("returns NWS's warnings for a US place at the rounded point, active ones first", async () => {
    const { fetch, calls } = upstream();
    const app = createApp({ config, fetch, now: () => NWS_RECORDED_AT });
    const res = await app.request(warningsPath(ANNAPOLIS));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { source: string; warnings: { event: string; level: string }[] };
    expect(body.source).toBe("nws");
    expect(body.warnings.map((w) => [w.event, w.level])).toEqual([
      ["Wind Advisory", "yellow"],
      ["High Wind Warning", "orange"],
      ["Coastal Flood Warning", "orange"],
      ["Coastal Flood Watch", "yellow"],
    ]);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).searchParams.get("point")).toBe("38.9784,-76.4922");
    expect(calls[0]!.userAgent).toBe("VindyWeather/0.0 (test@example.com)");
  });

  it("asks NWS once for the same point within WARNINGS_MAX_AGE, and again after it", async () => {
    const { fetch, calls } = upstream();
    const { now, advance } = clock(NWS_RECORDED_AT);
    const app = createApp({ config, fetch, now });
    await app.request(warningsPath(ANNAPOLIS));
    advance(WARNINGS_MAX_AGE - 1);
    await app.request(warningsPath({ ...ANNAPOLIS, lat: "38.9784", lon: "-76.4922" }));
    expect(calls).toHaveLength(1);
    advance(1);
    await app.request(warningsPath(ANNAPOLIS));
    expect(calls).toHaveLength(2);
  });

  it.each([
    ["is down", { status: 503 }],
    ["can't be reached", { down: true }],
  ])("answers 502 with the source when NWS %s", async (_case, failure: Upstream) => {
    const app = createApp({ config, fetch: upstream(failure).fetch, now: () => NWS_RECORDED_AT });
    const res = await app.request(warningsPath(ANNAPOLIS));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "NWS isn't responding", source: "nws" } satisfies ErrorBody);
  });
});

describe("GET /api/warnings: DWD via Bright Sky", () => {
  it("returns DWD's warnings for a German place at the rounded coordinates, active ones first", async () => {
    const { fetch, calls } = upstream();
    const app = createApp({ config, fetch, now: () => DWD_RECORDED_AT });
    const res = await app.request(warningsPath(OBERSTAUFEN));
    expect(res.status).toBe(200);
    const body = (await res.json()) as WarningsResponse & { source: string };
    expect(body.source).toBe("dwd");
    expect(body.warnings.map((w) => [w.event, w.level, w.area])).toEqual([
      ["snowfall", "orange", "Gemeinde Oberstaufen"],
      ["heavy snowfall", "red", "Gemeinde Oberstaufen"],
      ["gale-force gusts", "orange", "Gemeinde Oberstaufen"],
      ["wind gusts", "yellow", "Gemeinde Oberstaufen"],
      ["icy surfaces", "yellow", "Gemeinde Oberstaufen"],
      ["persistent rain", "orange", "Gemeinde Oberstaufen"],
      ["gale-force gusts", "orange", "Gemeinde Oberstaufen"],
      ["wind gusts", "yellow", "Gemeinde Oberstaufen"],
      ["gale-force gusts", "orange", "Gemeinde Oberstaufen"],
    ]);
    expect(calls).toEqual([
      { url: "https://api.brightsky.dev/alerts?lat=47.5557&lon=10.0224", userAgent: "VindyWeather/0.0 (test@example.com)" },
    ]);
  });

  it("answers 502 with the source when Bright Sky is down", async () => {
    const app = createApp({ config, fetch: upstream({ status: 503 }).fetch, now: () => DWD_RECORDED_AT });
    const res = await app.request(warningsPath(OBERSTAUFEN));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "DWD isn't responding", source: "dwd" } satisfies ErrorBody);
  });
});
