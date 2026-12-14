import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Forecast } from "@vindy/core";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const HOUR_MS = 3_600_000;

interface FixtureMeta {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  recordedAt: string;
}

interface Fixture extends FixtureMeta {
  body: string;
}

const dir = new URL("../../../packages/core/fixtures/metie/", import.meta.url);

function fixture(name: string): Fixture {
  const meta = JSON.parse(readFileSync(new URL(`${name}.json`, dir), "utf8")) as FixtureMeta;
  return { ...meta, body: readFileSync(new URL(`${name}.xml`, dir), "utf8") };
}

const DUBLIN = fixture("dublin");
const NEW_YORK = fixture("new-york");
const FIXTURES = [DUBLIN, NEW_YORK];
const RECORDED_AT = new Date(DUBLIN.recordedAt);

function metieFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const saved = FIXTURES.find((candidate) => candidate.url === url);
    if (!saved) throw new Error(`No saved Met Éireann response for ${url}`);
    return new Response(saved.body, { status: saved.status, headers: { "Content-Type": "application/xml" } });
  };
  return { fetch, calls };
}

function query(coordinates = DUBLIN.coordinates): Record<string, string> {
  return { source: "metie", lat: String(coordinates.lat), lon: String(coordinates.lon), tz: "Europe/Dublin" };
}

function forecastPath(q: Record<string, string>): string {
  return `/api/forecast?${new URLSearchParams(q)}`;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/forecast: Met Éireann", () => {
  it("serves Dublin in the common format with 1-hour expiry and caches for 1 hour", async () => {
    let now = RECORDED_AT;
    const { fetch, calls } = metieFake();
    const app = createApp({ config, fetch, cache: createMemoryCache(() => now), now: () => now });

    const res1 = await app.request(forecastPath(query()));
    expect(res1.status).toBe(200);
    const body = (await res1.json()) as Forecast;
    expect(body).toMatchObject({
      source: "metie",
      coordinates: DUBLIN.coordinates,
      timeZone: "Europe/Dublin",
      attribution: {
        text: "Copyright Met Éireann · Source met.ie · Modified from the original",
        url: "https://www.met.ie/about-us/specialised-services/open-data",
      },
      fetchedAt: RECORDED_AT.toISOString(),
      expiresAt: new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString(),
    });
    expect(body.current.time).toBe("2026-12-13T11:00:00.000Z");
    expect(body.hourly).toHaveLength(48);
    expect(body.daily.length).toBeGreaterThanOrEqual(9);
    expect(body.daily.length).toBeLessThanOrEqual(10);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");

    now = new Date(RECORDED_AT.getTime() + 30 * 60_000);
    const res2 = await app.request(forecastPath(query()));
    expect(res2.status).toBe(200);
    expect(calls).toHaveLength(1);

    now = new Date(RECORDED_AT.getTime() + HOUR_MS + 1000);
    const res3 = await app.request(forecastPath(query()));
    expect(res3.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it("returns 422 when Met Éireann returns an empty product for an out-of-coverage point", async () => {
    const app = createApp({ config, fetch: metieFake().fetch, now: () => RECORDED_AT });
    const res = await app.request(forecastPath({ ...query(NEW_YORK.coordinates), tz: "America/New_York" }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "Met Éireann doesn't cover this place", source: "metie" });
  });

  it("returns 502 when Met Éireann is unavailable", async () => {
    const app = createApp({
      config,
      fetch: async () => new Response("Service Unavailable", { status: 503 }),
      now: () => RECORDED_AT,
    });
    const res = await app.request(forecastPath(query()));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Met Éireann isn't responding", source: "metie" });
  });
});
