import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isDaylight, type Forecast } from "@vindy/core";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

interface FixtureMeta {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  recordedAt: string;
}

interface Fixture extends FixtureMeta {
  body: string;
}

const dir = new URL("../../../packages/core/fixtures/brightsky/", import.meta.url);

function fixture(name: string): Fixture {
  const meta = JSON.parse(readFileSync(new URL(`${name}.meta.json`, dir), "utf8")) as FixtureMeta;
  return { ...meta, body: readFileSync(new URL(`${name}.json`, dir), "utf8") };
}

const FIXTURES = [fixture("helgoland.sources"), fixture("helgoland.weather"), fixture("north-atlantic.sources")];
const [HELGOLAND_SOURCES, HELGOLAND_WEATHER] = FIXTURES as [Fixture, Fixture, Fixture];
const RECORDED_AT = new Date(HELGOLAND_WEATHER.recordedAt);

function sameRequest(recorded: string, requested: string): boolean {
  const a = new URL(recorded);
  const b = new URL(requested);
  if (a.pathname !== b.pathname) return false;
  if (a.pathname === "/weather") return a.searchParams.get("source_id") === b.searchParams.get("source_id");
  return a.search === b.search;
}

function brightSkyFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const saved = FIXTURES.find((candidate) => sameRequest(candidate.url, url));
    if (!saved) throw new Error(`No saved Bright Sky response for ${url}`);
    return new Response(saved.body, { status: saved.status, headers: { "Content-Type": "application/json" } });
  };
  return { fetch, calls };
}

function withEditedBody(name: "/sources" | "/weather", edit: (body: Record<string, unknown[]>) => void): typeof fetch {
  const fake = brightSkyFake();
  return async (input, init) => {
    const res = await fake.fetch(input, init);
    if (!new URL(String(input)).pathname.startsWith(name)) return res;
    const body = (await res.json()) as Record<string, unknown[]>;
    edit(body);
    return new Response(JSON.stringify(body), { status: res.status, headers: res.headers });
  };
}

function query(coordinates = HELGOLAND_SOURCES.coordinates): Record<string, string> {
  return { source: "dwd", lat: String(coordinates.lat), lon: String(coordinates.lon), tz: "Europe/Berlin" };
}

function forecastPath(q: Record<string, string>): string {
  return `/api/forecast?${new URLSearchParams(q)}`;
}

async function getForecast(q: Record<string, string>, fetch = brightSkyFake().fetch) {
  return createApp({ config, fetch, now: () => RECORDED_AT }).request(forecastPath(q));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/forecast: DWD via Bright Sky", () => {
  it("looks up the nearest running MOSMIX forecast, then fetches its forecast hours only", async () => {
    const { fetch, calls } = brightSkyFake();
    const res = await getForecast({ ...query(), lat: "54.18234", lon: "7.88571" }, fetch);
    expect(res.status).toBe(200);
    expect(calls.map((call) => call.url)).toEqual([
      "https://api.brightsky.dev/sources?lat=54.1823&lon=7.8857",
      "https://api.brightsky.dev/weather?source_id=2607&date=2026-12-09T18:00:00Z&last_date=2026-12-20T18:00:00Z&units=si",
    ]);
    for (const call of calls) {
      expect(call.headers.get("User-Agent")).toContain("test@example.com");
    }
  });

  it("returns the forecast in the common format, current conditions being the forecast for the current hour", async () => {
    const body = (await (await getForecast(query())).json()) as Forecast;
    expect(body).toMatchObject({
      source: "dwd",
      coordinates: { lat: 54.1823, lon: 7.8857 },
      timeZone: "Europe/Berlin",
      attribution: {
        text: "Based on data from Deutscher Wetterdienst",
        url: "https://www.dwd.de/EN/service/legal_notice/legal_notice.html",
      },
      fetchedAt: RECORDED_AT.toISOString(),
      expiresAt: new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString(),
    });
    expect(body.current).toEqual({
      time: "2026-12-09T18:00:00.000Z",
      condition: "overcast",
      isDaylight: isDaylight({ lat: 54.1823, lon: 7.8857 }, new Date("2026-12-09T18:00:00.000Z")),
      temperature: 9.2,
      dewPoint: 7.6,
      windSpeed: 9.77,
      windGust: 14.4,
      windDirection: 311,
      precipitation: 0.1,
      precipitationChance: 36,
      cloudCover: 91,
      pressure: 1010.7,
    });
    expect(body.hourly).toHaveLength(48);
    expect(body.daily.length).toBe(10);
  });

  it("reuses a cached forecast before its expiry, and after it fetches the forecast again without a new lookup", async () => {
    let now = RECORDED_AT;
    const { fetch, calls } = brightSkyFake();
    const app = createApp({ config, fetch, now: () => now, cache: createMemoryCache(() => now) });

    expect((await app.request(forecastPath(query()))).status).toBe(200);
    expect(calls).toHaveLength(2);

    now = new Date(RECORDED_AT.getTime() + HOUR_MS - 1);
    expect((await app.request(forecastPath(query()))).status).toBe(200);
    expect(calls).toHaveLength(2);

    now = new Date(RECORDED_AT.getTime() + HOUR_MS);
    const refreshed = (await (await app.request(forecastPath(query()))).json()) as Forecast;
    expect(refreshed.fetchedAt).toBe(now.toISOString());
    expect(calls.slice(2).map((call) => new URL(call.url).pathname)).toEqual(["/weather"]);

    now = new Date(RECORDED_AT.getTime() + DAY_MS);
    await app.request(forecastPath(query()));
    expect(calls.slice(3).map((call) => new URL(call.url).pathname)).toEqual(["/sources", "/weather"]);
  });
});

describe("GET /api/forecast: DWD via Bright Sky errors", () => {
  it("answers 422 when Bright Sky has no source near the place", async () => {
    const res = await getForecast(query({ lat: 30, lon: -40 }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "DWD doesn't cover this place", source: "dwd" });
  });

  it("answers 422 when no MOSMIX forecast near the place still runs", async () => {
    const fetch = withEditedBody("/sources", (body) => {
      body.sources = body.sources!.filter((source) => (source as { id: number }).id !== 2607);
      for (const source of body.sources as { observation_type: string; last_record: string }[]) {
        if (source.observation_type === "forecast") source.last_record = "2026-12-09T18:00:00+00:00";
      }
    });
    const res = await getForecast(query(), fetch);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "DWD doesn't cover this place", source: "dwd" });
  });

  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["/sources answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["/sources answers with a 404 that isn't about the place", async () => new Response('{"detail":"Not Found"}', { status: 404 })],
    ["/sources answers with HTML", async () => new Response("<html>Bad Gateway</html>")],
    [
      "/weather answers with HTTP 503",
      async (input, init) => {
        if (String(input).includes("/sources")) return brightSkyFake().fetch(input, init);
        return new Response("Service Unavailable", { status: 503 });
      },
    ],
    [
      "/weather answers with truncated JSON",
      async (input, init) => {
        if (String(input).includes("/sources")) return brightSkyFake().fetch(input, init);
        return new Response(HELGOLAND_WEATHER.body.slice(0, 1000));
      },
    ],
    [
      "/weather sends an unknown icon",
      withEditedBody("/weather", (body) => {
        (body.weather![5] as { icon: string }).icon = "tornado";
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getForecast(query(), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "DWD isn't responding", source: "dwd" });
  });
});
