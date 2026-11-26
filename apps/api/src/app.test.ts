import { readFileSync } from "node:fs";
import { testClient } from "hono/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SourceUnavailableError,
  type Forecast,
  type ForecastInterval,
  type SourceAdapter,
  type SourceForecast,
} from "@vindy/core";
import { createApp, type ErrorBody } from "./app.ts";
import { RETENTION_MS, createMemoryCache } from "./cache.ts";
import { readConfig } from "./config.ts";

const config = { contact: "test@example.com" };
const RECORDED_AT = new Date("2026-11-23T16:59:57.871Z");
const HOUR_MS = 3_600_000;
const FIXTURES = ["helsinki", "utsjoki", "baltic-sea", "riga", "vilnius", "new-york"] as const;
type Place = (typeof FIXTURES)[number];

interface Fixture {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  headers: { "cache-control": string | null };
  body: string;
}

const fixtures = Object.fromEntries(
  FIXTURES.map((place) => {
    const dir = new URL(`../../../packages/core/fixtures/fmi/`, import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(`${place}.json`, dir), "utf8"));
    return [place, { ...meta, body: readFileSync(new URL(`${place}.xml`, dir), "utf8") }];
  }),
) as Record<Place, Fixture>;

function fmiFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const latlon = new URL(url).searchParams.get("latlon");
    const fixture = Object.values(fixtures).find((f) => new URL(f.url).searchParams.get("latlon") === latlon);
    if (!fixture) throw new Error(`No saved FMI response for latlon=${latlon}`);
    const headers = new Headers({ "Content-Type": "text/xml" });
    if (fixture.headers["cache-control"]) headers.set("Cache-Control", fixture.headers["cache-control"]);
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function helsinkiRow(time: string): number {
  const start = new URL(fixtures.helsinki.url).searchParams.get("starttime")!;
  return (Date.parse(time) - Date.parse(start)) / HOUR_MS;
}

function helsinkiDate(time: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format(new Date(time));
}

function editedHelsinki(edit: (rows: string[][]) => void): typeof fetch {
  const open = "<gml:doubleOrNilReasonTupleList>";
  const close = "</gml:doubleOrNilReasonTupleList>";
  const { body } = fixtures.helsinki;
  const start = body.indexOf(open) + open.length;
  const end = body.indexOf(close, start);
  const rows = body
    .slice(start, end)
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/));
  edit(rows);
  const edited = `${body.slice(0, start)}\n${rows.map((row) => row.join(" ")).join("\n")}\n${body.slice(end)}`;
  const fake = fmiFake();
  return async (input, init) => {
    const res = await fake.fetch(input, init);
    return new Response(edited, { status: res.status, headers: res.headers });
  };
}

function forecastPath(query: Record<string, string>): string {
  return `/api/forecast?${new URLSearchParams(query)}`;
}

function placeQuery(place: Place, tz = "Europe/Helsinki"): Record<string, string> {
  const { lat, lon } = fixtures[place].coordinates;
  return { source: "fmi", lat: String(lat), lon: String(lon), tz };
}

async function forecastJson(res: Response | Promise<Response>): Promise<Forecast> {
  return (await (await res).json()) as Forecast;
}

async function errorJson(res: Response): Promise<ErrorBody> {
  return (await res.json()) as ErrorBody;
}

async function getForecast(query: Record<string, string>, fetch = fmiFake().fetch, now = RECORDED_AT) {
  return createApp({ config, fetch, now: () => now }).request(forecastPath(query));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("app", () => {
  it("answers the health check", async () => {
    const res = await createApp({ config, fetch: fmiFake().fetch }).request("/api/health");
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

describe("GET /api/forecast: query validation", () => {
  const valid = placeQuery("helsinki");
  const invalid: [string, Record<string, string>][] = [
    ["no source", { lat: valid.lat!, lon: valid.lon!, tz: valid.tz! }],
    ["no lat", { source: "fmi", lon: valid.lon!, tz: valid.tz! }],
    ["no lon", { source: "fmi", lat: valid.lat!, tz: valid.tz! }],
    ["no tz", { source: "fmi", lat: valid.lat!, lon: valid.lon! }],
    ["an unknown source", { ...valid, source: "bogus" }],
    ["lat above 90", { ...valid, lat: "90.1" }],
    ["lat below -90", { ...valid, lat: "-91" }],
    ["lon above 180", { ...valid, lon: "180.5" }],
    ["lon below -180", { ...valid, lon: "-181" }],
    ["a lat that isn't a number", { ...valid, lat: "north" }],
    ["an empty lon", { ...valid, lon: "" }],
    ["a lat in exponent notation", { ...valid, lat: "6e1" }],
    ["a lon of Infinity", { ...valid, lon: "Infinity" }],
    ["an invalid time zone", { ...valid, tz: "Mars/Olympus_Mons" }],
    ["an empty time zone", { ...valid, tz: "" }],
  ];

  it.each(invalid)("rejects %s with 400 without calling the source", async (_case, query) => {
    const { fetch, calls } = fmiFake();
    const res = await getForecast(query, fetch);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    expect(calls).toHaveLength(0);
  });

  it("names the invalid parameter", async () => {
    const res = await getForecast({ ...valid, tz: "Mars/Olympus_Mons" });
    expect((await errorJson(res)).error).toMatch(/tz/);
  });

  it("rejects a known source when its adapter is not registered", async () => {
    const { fetch, calls } = fmiFake();
    const res = await createApp({
      config,
      fetch,
      now: () => RECORDED_AT,
      adapters: {},
    }).request(forecastPath({ ...valid, source: "nws" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    expect(calls).toHaveLength(0);
  });

  it("accepts the coordinate and time zone limits", async () => {
    for (const query of [
      { ...valid, tz: "UTC" },
      { ...valid, tz: "America/Argentina/Buenos_Aires" },
      { ...valid, lat: "60", lon: "25" },
    ]) {
      const fake = fmiFake();
      const res = await getForecast(query, async (input, init) => {
        const url = new URL(String(input));
        url.searchParams.set("latlon", "60.1699,24.9384");
        return fake.fetch(url, init);
      });
      expect(res.status).toBe(200);
    }
  });
});

describe("GET /api/forecast: the FMI request", () => {
  it("asks FMI for the stored query from 25 hours before the current hour, with the rounded coordinates and parameters", async () => {
    const { fetch, calls } = fmiFake();
    const res = await getForecast({ ...placeQuery("helsinki"), lat: "60.169912", lon: "24.938376" }, fetch);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(fixtures.helsinki.url);
    const params = new URL(calls[0]!.url).searchParams;
    expect(params.get("storedquery_id")).toBe("fmi::forecast::edited::weather::scandinavia::point::multipointcoverage");
    expect(params.get("latlon")).toBe("60.1699,24.9384");
    expect(params.get("starttime")).toBe("2026-11-22T15:00:00Z");
    expect(params.get("endtime")).toBe("2026-12-04T15:00:00Z");
    expect(params.get("timestep")).toBe("60");
    expect(params.get("parameters")?.split(",")).toContain("SmartSymbol");
  });

  it("sends a User-Agent containing the operator's contact", async () => {
    const { fetch, calls } = fmiFake();
    await getForecast(placeQuery("helsinki"), fetch);
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");
  });

  it("caps FMI's Cache-Control expiry at one hour", async () => {
    const body = await forecastJson(getForecast(placeQuery("helsinki")));
    expect(body.fetchedAt).toBe("2026-11-23T16:59:57.871Z");
    expect(body.expiresAt).toBe("2026-11-23T17:59:57.871Z");
  });

  it("keeps FMI's expiry when it is shorter than one hour", async () => {
    const fake = fmiFake();
    const shortLived: typeof fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      return new Response(await res.text(), { status: res.status, headers: { "Cache-Control": "public, max-age=600" } });
    };
    const body = await forecastJson(getForecast(placeQuery("helsinki"), shortLived));
    expect(body.expiresAt).toBe("2026-11-23T17:09:57.871Z");
  });

  it("expires one hour after fetching when FMI sends no Cache-Control", async () => {
    const fake = fmiFake();
    const uncached: typeof fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      return new Response(await res.text(), { status: res.status, headers: { "Content-Type": "text/xml" } });
    };
    const body = await forecastJson(getForecast(placeQuery("helsinki"), uncached));
    expect(Date.parse(body.expiresAt) - Date.parse(body.fetchedAt)).toBe(HOUR_MS);
    expect(body.expiresAt).toBe("2026-11-23T17:59:57.871Z");
  });
});

describe("GET /api/forecast: the forecast", () => {
  it("returns Helsinki's forecast in the common format", async () => {
    const res = await getForecast(placeQuery("helsinki"));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body).toMatchObject({
      source: "fmi",
      coordinates: { lat: 60.1699, lon: 24.9384 },
      timeZone: "Europe/Helsinki",
      attribution: {
        text: "Finnish Meteorological Institute, CC BY 4.0",
        url: "https://en.ilmatieteenlaitos.fi/open-data-licence",
      },
    });
    expect(body.current).toEqual({
      time: "2026-11-23T16:00:00.000Z",
      condition: "mostly-cloudy",
      isDaylight: false,
      temperature: 1.73,
      feelsLike: -3.990375,
      windSpeed: 7.2,
      windGust: 12.6,
      windDirection: 15,
      precipitation: 0,
      precipitationChance: 34.3,
      humidity: 89.7,
      pressure: 1009.1,
      cloudCover: 90.2,
    });
  });

  it("leaves out the precipitation range on every hour and day", async () => {
    const body = await forecastJson(getForecast(placeQuery("helsinki")));
    for (const point of [body.current, ...body.hourly, ...body.daily]) {
      expect(point).not.toHaveProperty("precipitationMin");
      expect(point).not.toHaveProperty("precipitationMax");
    }
  });

  it("returns the next 48 hours, starting with the current hour", async () => {
    const now = new Date("2026-11-23T18:30:00Z");
    const body = await forecastJson(getForecast(placeQuery("helsinki"), undefined, now));
    expect(body.current.time).toBe("2026-11-23T18:00:00.000Z");
    expect(body.hourly).toHaveLength(48);
    expect(body.hourly[0]).toEqual(body.current);
    body.hourly.forEach((hour, i) => {
      expect(Date.parse(hour.time)).toBe(Date.parse("2026-11-23T18:00:00Z") + i * HOUR_MS);
    });
  });

  it("maps SmartSymbol to a condition and daylight", async () => {
    const helsinki = await forecastJson(getForecast(placeQuery("helsinki")));
    const noon = helsinki.hourly.find((h) => h.time === "2026-11-24T10:00:00.000Z");
    expect(noon?.isDaylight).toBe(true);

    const utsjoki = await forecastJson(getForecast(placeQuery("utsjoki")));
    expect(utsjoki.current.condition).toBe("partly-cloudy");
    const night = utsjoki.hourly.filter((h) => {
      const hour = new Date(h.time).getUTCHours();
      return hour >= 15 || hour < 7;
    });
    expect(night.length).toBeGreaterThan(0);
    for (const hour of night) expect(hour.isDaylight).toBe(false);
    for (const hour of utsjoki.hourly) expect(hour.condition).toEqual(expect.any(String));
  });

  it("caps the daily forecast at 10 days, without empty trailing days", async () => {
    const body = await forecastJson(getForecast(placeQuery("helsinki")));
    const dates = body.daily.map((d) => d.date);
    expect(dates[0]).toBe("2026-11-23");
    expect(dates.at(-1)).toBe("2026-12-02");
    expect(dates).toHaveLength(10);
    for (const day of body.daily) {
      expect(day.condition).toEqual(expect.any(String));
      expect(day.temperatureMin).toEqual(expect.any(Number));
      expect(day.temperatureMax).toEqual(expect.any(Number));
    }
  });

  it("starts today's daily row at local midnight, including the hours before the current hour", async () => {
    const body = await forecastJson(getForecast(placeQuery("helsinki")));
    const today = helsinkiDate(RECORDED_AT.toISOString());
    expect(today).toBe("2026-11-23");
    expect(body.daily[0]?.date).toBe(today);

    const midnight = new Date("2026-11-22T22:00:00Z");
    const fromMidnight = await forecastJson(getForecast(placeQuery("helsinki"), undefined, midnight));
    const todayHours = fromMidnight.hourly.filter((h) => helsinkiDate(h.time) === today);
    expect(todayHours).toHaveLength(24);
    const temperatures = todayHours.map((h) => h.temperature!);
    expect(body.daily[0]?.temperatureMin).toBe(Math.min(...temperatures));
    expect(body.daily[0]?.temperatureMax).toBe(Math.max(...temperatures));

    const fromNow = todayHours.filter((h) => h.time >= body.current.time).map((h) => h.temperature!);
    expect([Math.min(...fromNow), Math.max(...fromNow)]).not.toEqual([
      body.daily[0]?.temperatureMin,
      body.daily[0]?.temperatureMax,
    ]);
  });

  it("drops hours of only NaN before the start of FMI's forecast", async () => {
    const unedited = await forecastJson(getForecast(placeQuery("helsinki")));
    const fetch = editedHelsinki((rows) => {
      for (let i = 0; i < 3; i++) rows[i] = rows[i]!.map(() => "NaN");
    });
    const res = await getForecast(placeQuery("helsinki"), fetch);
    expect(res.status).toBe(200);
    expect(await forecastJson(res)).toEqual(unedited);
  });

  it("leaves out only the field whose value FMI sends as NaN", async () => {
    const HUMIDITY = 7;
    const fetch = editedHelsinki((rows) => {
      rows[helsinkiRow("2026-11-23T18:00:00Z")]![HUMIDITY] = "NaN";
    });
    const body = await forecastJson(getForecast(placeQuery("helsinki"), fetch));
    const hour = body.hourly[2]!;
    expect(hour.time).toBe("2026-11-23T18:00:00.000Z");
    expect(hour).not.toHaveProperty("humidity");
    const fields = Object.keys(body.hourly[1]!).filter((key) => key !== "humidity");
    expect(Object.keys(hour).sort()).toEqual(fields.sort());
    expect(body.hourly[1]!.humidity).toEqual(expect.any(Number));
    expect(body.hourly[3]!.humidity).toEqual(expect.any(Number));
  });

  it("splits the days in the requested time zone", async () => {
    const auckland = await forecastJson(getForecast(placeQuery("helsinki", "Pacific/Auckland")));
    expect(auckland.timeZone).toBe("Pacific/Auckland");
    expect(auckland.daily[0]?.date).toBe("2026-11-24");
    expect(auckland.daily.at(-1)?.date).toBe("2026-12-03");

    const westOfUtc = await forecastJson(getForecast(placeQuery("helsinki", "Etc/GMT+12")));
    expect(westOfUtc.daily[0]?.date).toBe("2026-11-23");
    expect(westOfUtc.daily.at(-1)?.date).toBe("2026-12-02");
  });

  it.each([
    ["baltic-sea", "Europe/Stockholm", "light-rain-showers"],
    ["riga", "Europe/Riga", "light-rain-showers"],
    ["vilnius", "Europe/Vilnius", "overcast"],
  ] as const)("parses %s", async (place, tz, condition) => {
    const res = await getForecast(placeQuery(place, tz));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body.coordinates).toEqual(fixtures[place].coordinates);
    expect(body.current.condition).toBe(condition);
    expect(body.hourly).toHaveLength(48);
    expect(body.daily.length).toBeGreaterThan(9);
  });
});

describe("GET /api/forecast: errors", () => {
  it("answers 422 for a place FMI doesn't cover", async () => {
    const res = await getForecast(placeQuery("new-york", "America/New_York"));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "FMI doesn't cover this place", source: "fmi" });
  });

  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["the request is aborted", async () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["FMI answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["FMI answers with a junk body", async () => new Response("<html>Service temporarily unavailable</html>")],
    ["FMI answers with a cut-off body", async () => new Response(fixtures.helsinki.body.slice(0, 20_000))],
    [
      "FMI sends an hour of only NaN inside the forecast",
      editedHelsinki((rows) => {
        rows[5] = rows[5]!.map(() => "NaN");
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getForecast(placeQuery("helsinki"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "FMI isn't responding", source: "fmi" });
  });

  it("answers 500 when FMI rejects the request for a reason other than coverage", async () => {
    const report = fixtures["new-york"].body.replace(/No data available[^<]*/, "Invalid parameter value");
    expect(report).not.toContain("No data available");
    const res = await getForecast(placeQuery("helsinki"), async () => new Response(report, { status: 400 }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong" });
  });

  it("answers 500 for anything else, without leaking details", async () => {
    const res = await getForecast(placeQuery("helsinki"), undefined, new Date("2027-01-01T00:00:00Z"));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Something went wrong" });
    expect(text).not.toMatch(/at |\.ts/);
  });
});

describe("GET /api/forecast: cache", () => {
  it("makes one source call for repeated requests within expiry and preserves expiresAt", async () => {
    let current = new Date(RECORDED_AT);
    const { fetch, calls } = fmiFake();
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;

    current = new Date(RECORDED_AT.getTime() + 10 * 60_000);
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as Forecast;

    expect(calls).toHaveLength(1);
    expect(second.expiresAt).toBe(first.expiresAt);
    expect(second.fetchedAt).toBe(first.fetchedAt);
    expect(second.current).toEqual(first.hourly[1]);
  });

  it("reuses one cached fetch across different time zones and computes each daily forecast", async () => {
    const current = new Date(RECORDED_AT);
    const { fetch, calls } = fmiFake();
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current }),
    );

    const helsinkiRes = await client.api.forecast.$get({
      query: { source: "fmi", lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" },
    });
    const aucklandRes = await client.api.forecast.$get({
      query: { source: "fmi", lat: "60.1699", lon: "24.9384", tz: "Pacific/Auckland" },
    });

    expect(helsinkiRes.status).toBe(200);
    expect(aucklandRes.status).toBe(200);
    expect(calls).toHaveLength(1);

    const helsinki = (await helsinkiRes.json()) as Forecast;
    const auckland = (await aucklandRes.json()) as Forecast;
    expect(helsinki.daily[0]?.date).toBe("2026-11-23");
    expect(auckland.daily[0]?.date).toBe("2026-11-24");
  });

  it("shares a cache entry for coordinates that round to the same 4 decimals", async () => {
    const current = new Date(RECORDED_AT);
    const { fetch, calls } = fmiFake();
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current }),
    );

    const first = await client.api.forecast.$get({
      query: { source: "fmi", lat: "60.169912", lon: "24.938376", tz: "Europe/Helsinki" },
    });
    const second = await client.api.forecast.$get({
      query: { source: "fmi", lat: "60.16994", lon: "24.93844", tz: "Europe/Helsinki" },
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("calls the source again once expiresAt has passed", async () => {
    let current = new Date(RECORDED_AT);
    const { fetch, calls } = fmiFake();
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;

    current = new Date(Date.parse(first.expiresAt));
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as Forecast;

    expect(calls).toHaveLength(2);
    expect(second.fetchedAt).toBe(current.toISOString());
    expect(second.expiresAt).toBe(new Date(current.getTime() + HOUR_MS).toISOString());
  });

  it("answers 502 instead of serving an expired forecast when the source fails after expiry", async () => {
    let current = new Date(RECORDED_AT);
    const fake = fmiFake();
    let failNext = false;
    const flakyFetch: typeof fetch = async (input, init) => {
      if (failNext) return new Response("Service Unavailable", { status: 503 });
      return fake.fetch(input, init);
    };
    const client = testClient(
      createApp({ config, fetch: flakyFetch, cache: createMemoryCache(() => current), now: () => current }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;

    failNext = true;
    current = new Date(Date.parse(first.expiresAt));
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(502);
    expect(await secondRes.json()).toEqual({ error: "FMI isn't responding", source: "fmi" });
  });
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("GET /api/forecast: in-flight coalescing", () => {
  it("shares one source call for concurrent requests for the same source and coordinates", async () => {
    const fake = fmiFake();
    const gate = deferred<void>();
    const started = deferred<void>();
    const heldFetch: typeof fetch = async (input, init) => {
      started.resolve();
      await gate.promise;
      return fake.fetch(input, init);
    };
    const client = testClient(
      createApp({ config, fetch: heldFetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const first = client.api.forecast.$get({ query });
    await started.promise;
    const second = client.api.forecast.$get({ query });
    await new Promise((resolve) => setTimeout(resolve, 0));

    gate.resolve();
    const [firstRes, secondRes] = await Promise.all([first, second]);

    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    expect(await firstRes.json()).toEqual(await secondRes.json());
  });

  it("shares one source call across different time zones and computes each daily forecast", async () => {
    const fake = fmiFake();
    const gate = deferred<void>();
    const started = deferred<void>();
    const heldFetch: typeof fetch = async (input, init) => {
      started.resolve();
      await gate.promise;
      return fake.fetch(input, init);
    };
    const client = testClient(
      createApp({ config, fetch: heldFetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
    );

    const helsinki = client.api.forecast.$get({
      query: { source: "fmi", lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" },
    });
    await started.promise;
    const auckland = client.api.forecast.$get({
      query: { source: "fmi", lat: "60.1699", lon: "24.9384", tz: "Pacific/Auckland" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    gate.resolve();
    const [helsinkiRes, aucklandRes] = await Promise.all([helsinki, auckland]);

    expect(helsinkiRes.status).toBe(200);
    expect(aucklandRes.status).toBe(200);
    expect(fake.calls).toHaveLength(1);

    const helsinkiBody = (await helsinkiRes.json()) as Forecast;
    const aucklandBody = (await aucklandRes.json()) as Forecast;
    expect(helsinkiBody.timeZone).toBe("Europe/Helsinki");
    expect(aucklandBody.timeZone).toBe("Pacific/Auckland");
    expect(helsinkiBody.daily[0]?.date).toBe("2026-11-23");
    expect(aucklandBody.daily[0]?.date).toBe("2026-11-24");
  });

  it("shares the error when a coalesced fetch fails and tries the source again next time", async () => {
    const fake = fmiFake();
    let fetchCount = 0;
    let failNext = true;
    const gate = deferred<void>();
    const started = deferred<void>();
    const flakyFetch: typeof fetch = async (input, init) => {
      fetchCount += 1;
      if (fetchCount === 1) {
        started.resolve();
        await gate.promise;
      }
      if (failNext) return new Response("Service Unavailable", { status: 503 });
      return fake.fetch(input, init);
    };
    const client = testClient(
      createApp({ config, fetch: flakyFetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const first = client.api.forecast.$get({ query });
    await started.promise;
    const second = client.api.forecast.$get({ query });
    await new Promise((resolve) => setTimeout(resolve, 0));

    gate.resolve();
    const [firstRes, secondRes] = await Promise.all([first, second]);

    expect(firstRes.status).toBe(502);
    expect(secondRes.status).toBe(502);
    expect(await firstRes.json()).toEqual({ error: "FMI isn't responding", source: "fmi" });
    expect(await secondRes.json()).toEqual({ error: "FMI isn't responding", source: "fmi" });
    expect(fetchCount).toBe(1);

    failNext = false;
    const retryRes = await client.api.forecast.$get({ query });
    expect(retryRes.status).toBe(200);
    expect(fetchCount).toBe(2);
    expect(fake.calls).toHaveLength(1);
  });

  it("coalesces concurrent requests even when both await an async cache lookup simultaneously", async () => {
    const fake = fmiFake();
    const backing = createMemoryCache(() => RECORDED_AT);
    const lookupGate = deferred<void>();
    const fetchGate = deferred<void>();
    const fetchStarted = deferred<void>();
    let getCount = 0;

    const slowCache = {
      async get(key: string) {
        getCount += 1;
        await lookupGate.promise;
        return backing.get(key);
      },
      put: backing.put,
      delete: backing.delete,
    };

    const heldFetch: typeof fetch = async (input, init) => {
      fetchStarted.resolve();
      await fetchGate.promise;
      return fake.fetch(input, init);
    };

    const client = testClient(
      createApp({ config, fetch: heldFetch, cache: slowCache, now: () => RECORDED_AT }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const first = client.api.forecast.$get({ query });
    const second = client.api.forecast.$get({ query });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getCount).toBe(2);

    lookupGate.resolve();
    await fetchStarted.promise;

    const third = client.api.forecast.$get({ query });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getCount).toBe(2);

    fetchGate.resolve();
    const [firstRes, secondRes, thirdRes] = await Promise.all([first, second, third]);

    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);
    expect(thirdRes.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
  });
});

function cappedExpiry(fetchedAt: Date, headers: Headers): string {
  const maxExpiry = fetchedAt.getTime() + HOUR_MS;
  const expiresHeader = headers.get("Expires");
  if (expiresHeader) {
    const parsed = Date.parse(expiresHeader);
    if (!Number.isNaN(parsed)) {
      return new Date(Math.min(parsed, maxExpiry)).toISOString();
    }
  }
  const match = headers.get("Cache-Control")?.match(/(?:^|[,\s])max-age=(\d+)/i);
  if (match) {
    return new Date(Math.min(fetchedAt.getTime() + Number(match[1]) * 1000, maxExpiry)).toISOString();
  }
  return new Date(maxExpiry).toISOString();
}

function syntheticIntervals(temperature: number): ForecastInterval[] {
  const start = Date.parse("2026-11-22T15:00:00.000Z");
  return Array.from({ length: 120 }, (_, i) => ({
    time: new Date(start + i * HOUR_MS).toISOString(),
    durationHours: 1,
    condition: "clear",
    isDaylight: false,
    temperature,
  }));
}

const fakeConditionalMetno: SourceAdapter = {
  id: "metno",
  kind: "official",
  attribution: { text: "MET Norway, CC BY 4.0", url: "https://api.met.no/doc/License" },
  covers: () => true,
  async fetchForecast(coordinates, ctx, previous) {
    const fetchedAt = ctx.now();
    const headers: Record<string, string> = { "User-Agent": ctx.userAgent };
    if (previous?.lastModified) {
      headers["If-Modified-Since"] = previous.lastModified;
    }
    const response = await ctx.fetch("https://example.test/metno", { headers });
    const expiresAt = cappedExpiry(fetchedAt, response.headers);

    if (response.status === 304) {
      if (!previous) throw new SourceUnavailableError("metno", "Unexpected 304");
      const lastModified = response.headers.get("Last-Modified") ?? previous.lastModified;
      const refreshed: SourceForecast = {
        ...previous,
        fetchedAt: fetchedAt.toISOString(),
        expiresAt,
      };
      if (lastModified !== undefined) refreshed.lastModified = lastModified;
      return refreshed;
    }

    if (response.status !== 200) {
      throw new SourceUnavailableError("metno", `HTTP ${response.status}`);
    }

    const body = (await response.json()) as { temperature: number };
    const forecast: SourceForecast = {
      source: "metno",
      coordinates,
      intervals: syntheticIntervals(body.temperature),
      attribution: fakeConditionalMetno.attribution,
      fetchedAt: fetchedAt.toISOString(),
      expiresAt,
    };
    const lastModified = response.headers.get("Last-Modified");
    if (lastModified !== null) forecast.lastModified = lastModified;
    return forecast;
  },
};

describe("GET /api/forecast: conditional requests", () => {
  const query = { source: "metno" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

  it("sends If-Modified-Since after expiry, reuses the stored forecast on 304 with capped expiry, and skips source calls until the new expiry", async () => {
    let current = new Date(RECORDED_AT);
    const seenIfModifiedSince: (string | null)[] = [];
    const lastModified = "Mon, 23 Nov 2026 16:55:00 GMT";
    let calls = 0;

    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenIfModifiedSince.push(headers.get("If-Modified-Since"));
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ temperature: 3.5 }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Last-Modified": lastModified,
            "Cache-Control": "public, max-age=1800",
          },
        });
      }
      return new Response(null, {
        status: 304,
        headers: {
          "Cache-Control": "public, max-age=7200",
        },
      });
    };

    const cache = createMemoryCache(() => current);
    const client = testClient(
      createApp({
        config,
        fetch,
        cache,
        now: () => current,
        adapters: { metno: fakeConditionalMetno },
      }),
    );

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;
    expect(first.current.temperature).toBe(3.5);
    expect(seenIfModifiedSince).toEqual([null]);

    const storedAfterFirst = await cache.get("metno:60.1699,24.9384");
    expect(storedAfterFirst?.lastModified).toBe(lastModified);

    current = new Date(Date.parse(first.expiresAt));
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as Forecast;

    expect(seenIfModifiedSince).toEqual([null, lastModified]);
    expect(second.current.temperature).toBe(3.5);
    expect(second.fetchedAt).toBe(current.toISOString());
    expect(second.expiresAt).toBe(new Date(current.getTime() + HOUR_MS).toISOString());

    const storedAfterRefresh = await cache.get("metno:60.1699,24.9384");
    expect(storedAfterRefresh?.lastModified).toBe(lastModified);

    current = new Date(current.getTime() + 30 * 60_000);
    const thirdRes = await client.api.forecast.$get({ query });
    expect(thirdRes.status).toBe(200);
    const third = (await thirdRes.json()) as Forecast;

    expect(seenIfModifiedSince).toHaveLength(2);
    expect(third.fetchedAt).toBe(second.fetchedAt);
    expect(third.expiresAt).toBe(second.expiresAt);
  });

  it("replaces the stored forecast when the source answers 200 after expiry", async () => {
    let current = new Date(RECORDED_AT);
    const seenIfModifiedSince: (string | null)[] = [];
    const firstLastModified = "Mon, 23 Nov 2026 16:55:00 GMT";
    const secondLastModified = "Mon, 23 Nov 2026 17:55:00 GMT";
    let calls = 0;

    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenIfModifiedSince.push(headers.get("If-Modified-Since"));
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ temperature: 2.0 }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Last-Modified": firstLastModified,
            "Cache-Control": "public, max-age=1800",
          },
        });
      }
      if (calls === 2) {
        return new Response(JSON.stringify({ temperature: 7.5 }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Last-Modified": secondLastModified,
            "Cache-Control": "public, max-age=1800",
          },
        });
      }
      return new Response(null, {
        status: 304,
        headers: {
          "Cache-Control": "public, max-age=1800",
        },
      });
    };

    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createMemoryCache(() => current),
        now: () => current,
        adapters: { metno: fakeConditionalMetno },
      }),
    );

    const first = (await (await client.api.forecast.$get({ query })).json()) as Forecast;
    expect(first.current.temperature).toBe(2.0);

    current = new Date(Date.parse(first.expiresAt));
    const second = (await (await client.api.forecast.$get({ query })).json()) as Forecast;
    expect(second.current.temperature).toBe(7.5);
    expect(second.fetchedAt).toBe(current.toISOString());

    current = new Date(Date.parse(second.expiresAt));
    const third = (await (await client.api.forecast.$get({ query })).json()) as Forecast;
    expect(third.current.temperature).toBe(7.5);

    expect(seenIfModifiedSince).toEqual([null, firstLastModified, secondLastModified]);
  });

  it("sends no If-Modified-Since when the expired entry has no lastModified", async () => {
    let current = new Date(RECORDED_AT);
    const seenIfModifiedSince: (string | null)[] = [];

    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenIfModifiedSince.push(headers.get("If-Modified-Since"));
      return new Response(JSON.stringify({ temperature: 4.0 }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=1800",
        },
      });
    };

    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createMemoryCache(() => current),
        now: () => current,
        adapters: { metno: fakeConditionalMetno },
      }),
    );

    const first = (await (await client.api.forecast.$get({ query })).json()) as Forecast;
    current = new Date(Date.parse(first.expiresAt));
    const secondRes = await client.api.forecast.$get({ query });

    expect(secondRes.status).toBe(200);
    expect(seenIfModifiedSince).toEqual([null, null]);
  });

  it("sends no If-Modified-Since once the 24-hour retention period has passed", async () => {
    let current = new Date(RECORDED_AT);
    const seenIfModifiedSince: (string | null)[] = [];

    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenIfModifiedSince.push(headers.get("If-Modified-Since"));
      return new Response(JSON.stringify({ temperature: 4.0 }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Last-Modified": "Mon, 23 Nov 2026 16:55:00 GMT",
          "Cache-Control": "public, max-age=1800",
        },
      });
    };

    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createMemoryCache(() => current),
        now: () => current,
        adapters: { metno: fakeConditionalMetno },
      }),
    );

    const first = (await (await client.api.forecast.$get({ query })).json()) as Forecast;
    current = new Date(Date.parse(first.expiresAt) + RETENTION_MS);
    const secondRes = await client.api.forecast.$get({ query });

    expect(secondRes.status).toBe(200);
    expect(seenIfModifiedSince).toEqual([null, null]);
  });
});

describe("the typed client", () => {
  it("infers the forecast response", async () => {
    const client = testClient(createApp({ config, fetch: fmiFake().fetch, now: () => RECORDED_AT }));
    const res = await client.api.forecast.$get({
      query: { source: "fmi", lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" },
    });
    if (res.status !== 200) throw new Error(`status ${res.status}`);
    const body = await res.json();
    const condition: string = body.current.condition;
    const daylight: boolean | undefined = body.hourly[0]?.isDaylight;
    expect(condition).toBe("mostly-cloudy");
    expect(daylight).toBe(false);
  });
});

const SMHI_FIXTURES = ["stockholm", "helsinki", "kiruna", "svalbard"] as const;
type SmhiPlace = (typeof SMHI_FIXTURES)[number];

interface SmhiFixture {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  headers: { "cache-control": string | null };
  recordedAt: string;
  body: string;
}

const smhiFixtures = Object.fromEntries(
  SMHI_FIXTURES.map((place) => {
    const dir = new URL(`../../../packages/core/fixtures/smhi/`, import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(`${place}.meta.json`, dir), "utf8"));
    return [place, { ...meta, body: readFileSync(new URL(`${place}.body.txt`, dir), "utf8") }];
  }),
) as Record<SmhiPlace, SmhiFixture>;

const SMHI_RECORDED_AT = new Date(smhiFixtures.stockholm.recordedAt);

function smhiFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const fixture = Object.values(smhiFixtures).find((f) => f.url === url);
    if (!fixture) throw new Error(`No saved SMHI response for ${url}`);
    const headers = new Headers({ "Content-Type": "application/json" });
    if (fixture.headers["cache-control"]) headers.set("Cache-Control", fixture.headers["cache-control"]);
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function smhiQuery(place: SmhiPlace, tz = "Europe/Stockholm"): Record<string, string> {
  const { lat, lon } = smhiFixtures[place].coordinates;
  return { source: "smhi", lat: String(lat), lon: String(lon), tz };
}

function editedStockholm(
  edit: (payload: { timeSeries: { time: string; data: Record<string, unknown> }[] }) => void,
): typeof fetch {
  const payload = JSON.parse(smhiFixtures.stockholm.body) as {
    timeSeries: { time: string; data: Record<string, unknown> }[];
  };
  edit(payload);
  const edited = JSON.stringify(payload);
  const fake = smhiFake();
  return async (input, init) => {
    const res = await fake.fetch(input, init);
    return new Response(edited, { status: res.status, headers: res.headers });
  };
}

async function getSmhiForecast(query: Record<string, string>, fetch = smhiFake().fetch, now = SMHI_RECORDED_AT) {
  return createApp({ config, fetch, now: () => now }).request(forecastPath(query));
}

describe("GET /api/forecast: SMHI", () => {
  it("rounds coordinates to 4 decimals in the SMHI request and sends the operator's contact in User-Agent", async () => {
    const { fetch, calls } = smhiFake();
    const res = await getSmhiForecast(
      { source: "smhi", lat: "59.32934", lon: "18.06856", tz: "Europe/Stockholm" },
      fetch,
    );
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/18.0686/lat/59.3293/data.json",
    );
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");
  });

  it("returns Stockholm's full forecast with 48 hourly entries, daily forecast up to 10 days, attribution, and expiry", async () => {
    const res = await getSmhiForecast(smhiQuery("stockholm"));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body).toMatchObject({
      source: "smhi",
      coordinates: { lat: 59.3293, lon: 18.0686 },
      timeZone: "Europe/Stockholm",
      attribution: {
        text: "SMHI, CC BY 4.0",
        url: "https://opendata.smhi.se/metfcst/snow1gv1/",
      },
      fetchedAt: SMHI_RECORDED_AT.toISOString(),
      expiresAt: new Date(SMHI_RECORDED_AT.getTime() + HOUR_MS).toISOString(),
    });
    expect(body.hourly).toHaveLength(48);
    expect(body.hourly[0]).toEqual(body.current);
    expect(body.current.cloudCover).toBe(100);
    expect(body.daily.length).toBeGreaterThanOrEqual(8);
    expect(body.daily.length).toBeLessThanOrEqual(10);
    expect(body.daily[0]?.date).toBe("2026-11-24");
    expect(body.daily.at(-1)?.date).toBe("2026-12-03");
    for (const day of body.daily) {
      expect(day.condition).toEqual(expect.any(String));
      expect(day.temperatureMin).toEqual(expect.any(Number));
      expect(day.temperatureMax).toEqual(expect.any(Number));
    }
  });

  it("caps Cache-Control expiry at one hour and respects shorter max-age", async () => {
    const fake = smhiFake();
    const longLived: typeof fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      return new Response(await res.text(), { status: res.status, headers: { "Cache-Control": "max-age=7200" } });
    };
    const capped = await forecastJson(getSmhiForecast(smhiQuery("stockholm"), longLived));
    expect(capped.expiresAt).toBe(new Date(SMHI_RECORDED_AT.getTime() + HOUR_MS).toISOString());

    const shortLived: typeof fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      return new Response(await res.text(), { status: res.status, headers: { "Cache-Control": "max-age=600" } });
    };
    const shorter = await forecastJson(getSmhiForecast(smhiQuery("stockholm"), shortLived));
    expect(shorter.expiresAt).toBe(new Date(SMHI_RECORDED_AT.getTime() + 600_000).toISOString());
  });

  it("marks night hours as isDaylight: false and daytime hours as isDaylight: true", async () => {
    const body = await forecastJson(getSmhiForecast(smhiQuery("stockholm")));
    const midnight = body.hourly.find((h) => h.time === "2026-11-24T23:00:00.000Z");
    const midday = body.hourly.find((h) => h.time === "2026-11-24T11:00:00.000Z");
    expect(midnight?.isDaylight).toBe(false);
    expect(midday?.isDaylight).toBe(true);
    expect(body.hourly.some((h) => h.isDaylight === false)).toBe(true);
    expect(body.hourly.some((h) => h.isDaylight === true)).toBe(true);
  });

  it("returns SMHI's precipitation range on each hour, as the source sends it", async () => {
    const payload = JSON.parse(smhiFixtures.stockholm.body) as {
      timeSeries: { time: string; intervalParametersStartTime?: string; data: Record<string, number> }[];
    };
    const sourceHours = new Map(
      payload.timeSeries
        .filter((entry) => entry.intervalParametersStartTime !== undefined)
        .map((entry) => [new Date(entry.intervalParametersStartTime!).toISOString(), entry.data]),
    );

    const body = await forecastJson(getSmhiForecast(smhiQuery("stockholm")));
    expect(body.hourly).toHaveLength(48);
    for (const hour of body.hourly) {
      const data = sourceHours.get(hour.time);
      expect(data, hour.time).toBeDefined();
      expect(hour.precipitationMin, hour.time).toBe(data!.precipitation_amount_min);
      expect(hour.precipitationMax, hour.time).toBe(data!.precipitation_amount_max);
    }
    expect(body.hourly.some((hour) => (hour.precipitationMax ?? 0) > 0)).toBe(true);
    expect(body.current).toMatchObject({ precipitationMin: 0.1, precipitationMax: 0.1 });
  });

  it("leaves the daily forecast unchanged by the precipitation range", async () => {
    const withRange = await forecastJson(getSmhiForecast(smhiQuery("stockholm")));
    const fetch = editedStockholm((payload) => {
      for (const entry of payload.timeSeries) {
        delete entry.data.precipitation_amount_min;
        delete entry.data.precipitation_amount_max;
      }
    });
    const withoutRange = await forecastJson(getSmhiForecast(smhiQuery("stockholm"), fetch));
    expect(withoutRange.current).not.toHaveProperty("precipitationMin");
    expect(withoutRange.current).not.toHaveProperty("precipitationMax");
    expect(withRange.daily).toEqual(withoutRange.daily);
    for (const day of withRange.daily) {
      expect(day).not.toHaveProperty("precipitationMin");
      expect(day).not.toHaveProperty("precipitationMax");
    }
  });

  it("leaves out fields whose value SMHI sends as 9999", async () => {
    const fetch = editedStockholm((payload) => {
      payload.timeSeries[0]!.data.relative_humidity = 9999;
      payload.timeSeries[0]!.data.cloud_area_fraction = 9999;
      payload.timeSeries[0]!.data.wind_speed_of_gust = 9999;
    });
    const res = await getSmhiForecast(smhiQuery("stockholm"), fetch);
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body.current).not.toHaveProperty("humidity");
    expect(body.current).not.toHaveProperty("cloudCover");
    expect(body.current).not.toHaveProperty("windGust");
    expect(body.current.temperature).toEqual(expect.any(Number));
    expect(body.hourly[1]?.humidity).toEqual(expect.any(Number));
  });

  it("answers 422 for a place outside SMHI's area", async () => {
    const res = await getSmhiForecast(smhiQuery("svalbard", "Arctic/Longyearbyen"));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "SMHI doesn't cover this place", source: "smhi" });
  });

  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["SMHI answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["SMHI answers with a junk body", async () => new Response("<html>Service unavailable</html>")],
    ["SMHI answers with cut-off JSON", async () => new Response(smhiFixtures.stockholm.body.slice(0, 500))],
    [
      "SMHI sends an unknown symbol_code",
      editedStockholm((payload) => {
        payload.timeSeries[0]!.data.symbol_code = 99;
      }),
    ],
    [
      "SMHI sends 9999 as symbol_code",
      editedStockholm((payload) => {
        payload.timeSeries[0]!.data.symbol_code = 9999;
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getSmhiForecast(smhiQuery("stockholm"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "SMHI isn't responding", source: "smhi" });
  });
});
