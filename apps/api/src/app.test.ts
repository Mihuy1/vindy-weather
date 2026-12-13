import { readFileSync } from "node:fs";
import { testClient } from "hono/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Forecast } from "@vindy/core";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";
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
    ["no tz", { source: "fmi", lat: valid.lat!, lon: valid.lon! }],
    ["an unknown source", { ...valid, source: "bogus" }],
    ["lat above 90", { ...valid, lat: "90.1" }],
    ["lon below -180", { ...valid, lon: "-181" }],
    ["a lat that isn't a number", { ...valid, lat: "north" }],
    ["a lat in exponent notation", { ...valid, lat: "6e1" }],
    ["an invalid time zone", { ...valid, tz: "Mars/Olympus_Mons" }],
  ];

  it.each(invalid)("rejects %s with 400 without calling the source", async (_case, query) => {
    const { fetch, calls } = fmiFake();
    const res = await getForecast(query, fetch);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    expect(calls).toHaveLength(0);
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

});

describe("GET /api/forecast: errors", () => {
  it("answers 422 for a place FMI doesn't cover", async () => {
    const res = await getForecast(placeQuery("new-york", "America/New_York"));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "FMI doesn't cover this place", source: "fmi" });
  });

  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["FMI answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["FMI answers with a junk body", async () => new Response("<html>Service temporarily unavailable</html>")],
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

    const slowCache = {
      async get(key: string) {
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

    lookupGate.resolve();
    await fetchStarted.promise;

    const third = client.api.forecast.$get({ query });
    await new Promise((resolve) => setTimeout(resolve, 0));

    fetchGate.resolve();
    const [firstRes, secondRes, thirdRes] = await Promise.all([first, second, third]);

    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);
    expect(thirdRes.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    const firstBody = await firstRes.json();
    expect(await secondRes.json()).toEqual(firstBody);
    expect(await thirdRes.json()).toEqual(firstBody);
  });
});

describe("GET /api/forecast: conditional requests", () => {
  const metnoDir = new URL("../../../packages/core/fixtures/metno/", import.meta.url);
  const oslo = {
    ...(JSON.parse(readFileSync(new URL("oslo.meta.json", metnoDir), "utf8")) as {
      recordedAt: string;
      headers: { expires: string; "last-modified": string };
    }),
    body: readFileSync(new URL("oslo.json", metnoDir), "utf8"),
  };
  const query = { source: "metno" as const, lat: "59.9139", lon: "10.7522", tz: "Europe/Oslo" };

  function osloResponse(headers: Record<string, string>, body = oslo.body): Response {
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json", ...headers } });
  }

  function warmerOslo(degrees: number): string {
    const doc = JSON.parse(oslo.body) as {
      properties: { timeseries: { data: { instant: { details: { air_temperature: number } } } }[] };
    };
    for (const entry of doc.properties.timeseries) {
      entry.data.instant.details.air_temperature += degrees;
    }
    return JSON.stringify(doc);
  }

  function metnoUpstream(answers: ((now: Date) => Response)[]) {
    let current = new Date(oslo.recordedAt);
    const ifModifiedSince: (string | null)[] = [];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      ifModifiedSince.push(new Headers(init?.headers).get("If-Modified-Since"));
      const answer = answers[ifModifiedSince.length - 1];
      if (!answer) throw new Error("Unexpected MET Norway request");
      return answer(current);
    };
    const cache = createMemoryCache(() => current);
    const defaultClient = testClient(createApp({ config, fetch, cache, now: () => current }));
    return {
      ifModifiedSince,
      setNow(next: Date) {
        current = next;
      },
      async forecast(forecastCacheVersion?: number) {
        const client =
          forecastCacheVersion === undefined
            ? defaultClient
            : testClient(createApp({ config, fetch, cache, now: () => current, forecastCacheVersion }));
        const res = await client.api.forecast.$get({ query });
        expect(res.status).toBe(200);
        return (await res.json()) as Forecast;
      },
    };
  }

  it("replaces the stored forecast when MET Norway answers 200 after expiry, and revalidates against the new Last-Modified", async () => {
    const newerLastModified = "Tue, 24 Nov 2026 07:53:00 GMT";
    const upstream = metnoUpstream([
      () => osloResponse({ Expires: oslo.headers.expires, "Last-Modified": oslo.headers["last-modified"] }),
      (now) =>
        osloResponse(
          { Expires: new Date(now.getTime() + 60_000).toUTCString(), "Last-Modified": newerLastModified },
          warmerOslo(10),
        ),
      (now) => new Response(null, { status: 304, headers: { Expires: new Date(now.getTime() + 60_000).toUTCString() } }),
    ]);

    const first = await upstream.forecast();

    upstream.setNow(new Date(first.expiresAt));
    const second = await upstream.forecast();
    expect(second.fetchedAt).toBe(first.expiresAt);
    expect(second.current.time).toBe(first.current.time);
    expect(second.current.temperature).toBeCloseTo(first.current.temperature! + 10);

    upstream.setNow(new Date(second.expiresAt));
    const third = await upstream.forecast();
    expect(third.fetchedAt).toBe(second.expiresAt);
    expect(third.current).toEqual(second.current);

    expect(upstream.ifModifiedSince).toEqual([null, oslo.headers["last-modified"], newerLastModified]);
  });

  it("bypasses cached forecasts and omits If-Modified-Since when the forecast cache version changes", async () => {
    const upstream = metnoUpstream([
      () => osloResponse({ Expires: oslo.headers.expires, "Last-Modified": oslo.headers["last-modified"] }),
      () =>
        osloResponse(
          { Expires: oslo.headers.expires, "Last-Modified": "Tue, 24 Nov 2026 07:53:00 GMT" },
          warmerOslo(10),
        ),
    ]);

    const first = await upstream.forecast(1);
    upstream.setNow(new Date(Date.parse(first.fetchedAt) + 60_000));
    expect(Date.parse(first.expiresAt)).toBeGreaterThan(Date.parse(first.fetchedAt) + 60_000);

    const second = await upstream.forecast(2);
    expect(second.current.temperature).toBeCloseTo(first.current.temperature! + 10);
    expect(upstream.ifModifiedSince).toEqual([null, null]);

    const cachedFirst = await upstream.forecast(1);
    expect(cachedFirst.current.temperature).toBe(first.current.temperature);
    expect(upstream.ifModifiedSince).toEqual([null, null]);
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
    ["SMHI answers with a junk body", async () => new Response("<html>Service unavailable</html>")],
    [
      "SMHI sends an unknown symbol_code",
      editedStockholm((payload) => {
        payload.timeSeries[0]!.data.symbol_code = 99;
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getSmhiForecast(smhiQuery("stockholm"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "SMHI isn't responding", source: "smhi" });
  });
});
