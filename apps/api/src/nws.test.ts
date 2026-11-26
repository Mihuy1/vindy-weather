import { readFileSync } from "node:fs";
import { testClient } from "hono/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isDaylight, type Forecast } from "@vindy/core";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const COVERED_PLACES = ["new-york", "anchorage", "san-juan"] as const;
const ALL_PLACES = [...COVERED_PLACES, "helsinki"] as const;
type CoveredPlace = (typeof COVERED_PLACES)[number];
type AnyPlace = (typeof ALL_PLACES)[number];

interface FixtureMeta {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  headers: {
    "cache-control": string | null;
    expires: string | null;
    "last-modified": string | null;
  };
  recordedAt: string;
}

interface PointsFixture extends FixtureMeta {
  body: string;
}

interface HourlyFixture extends FixtureMeta {
  body: string;
}

const dir = new URL("../../../packages/core/fixtures/nws/", import.meta.url);

const pointsFixtures = Object.fromEntries(
  ALL_PLACES.map((place) => {
    const meta = JSON.parse(readFileSync(new URL(`${place}.points.meta.json`, dir), "utf8")) as FixtureMeta;
    return [place, { ...meta, body: readFileSync(new URL(`${place}.points.json`, dir), "utf8") }];
  }),
) as Record<AnyPlace, PointsFixture>;

const hourlyFixtures = Object.fromEntries(
  COVERED_PLACES.map((place) => {
    const meta = JSON.parse(readFileSync(new URL(`${place}.hourly.meta.json`, dir), "utf8")) as FixtureMeta;
    return [place, { ...meta, body: readFileSync(new URL(`${place}.hourly.json`, dir), "utf8") }];
  }),
) as Record<CoveredPlace, HourlyFixture>;

const RECORDED_AT = new Date(hourlyFixtures["new-york"].recordedAt);

function makeResponse(fixture: { status: number; headers: FixtureMeta["headers"]; body: string }): Response {
  const headers = new Headers({ "Content-Type": "application/geo+json" });
  if (fixture.headers["cache-control"]) headers.set("Cache-Control", fixture.headers["cache-control"]);
  if (fixture.headers.expires) headers.set("Expires", fixture.headers.expires);
  if (fixture.headers["last-modified"]) headers.set("Last-Modified", fixture.headers["last-modified"]);
  return new Response(fixture.body, { status: fixture.status, headers });
}

function nwsFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const pointFixture = Object.values(pointsFixtures).find((f) => f.url === url);
    if (pointFixture) {
      return makeResponse(pointFixture);
    }
    const hourlyFixture = Object.values(hourlyFixtures).find((f) => f.url === url);
    if (hourlyFixture) {
      return makeResponse(hourlyFixture);
    }
    throw new Error(`No saved NWS response for ${url}`);
  };
  return { fetch, calls };
}

function editedNewYorkHourly(edit: (periods: Array<Record<string, unknown>>) => void): typeof fetch {
  const parsed = JSON.parse(hourlyFixtures["new-york"].body) as {
    properties: { periods: Array<Record<string, unknown>> };
  };
  edit(parsed.properties.periods);
  const edited = JSON.stringify(parsed);
  const fake = nwsFake();
  return async (input, init) => {
    const res = await fake.fetch(input, init);
    if (String(input).includes("/forecast/hourly")) {
      return new Response(edited, { status: res.status, headers: res.headers });
    }
    return res;
  };
}

function placeQuery(place: AnyPlace, tz = "America/New_York"): Record<string, string> {
  const { lat, lon } = pointsFixtures[place].coordinates;
  return { source: "nws", lat: String(lat), lon: String(lon), tz };
}

function forecastPath(query: Record<string, string>): string {
  return `/api/forecast?${new URLSearchParams(query)}`;
}

async function forecastJson(res: Response | Promise<Response>): Promise<Forecast> {
  return (await (await res).json()) as Forecast;
}

async function getForecast(query: Record<string, string>, fetch = nwsFake().fetch, now = RECORDED_AT) {
  return createApp({ config, fetch, now: () => now }).request(forecastPath(query));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/forecast: NWS request and etiquette", () => {
  it("rounds coordinates to 4 decimals for /points and sends User-Agent on both requests", async () => {
    const { fetch, calls } = nwsFake();
    const res = await getForecast({ ...placeQuery("new-york"), lat: "40.71284", lon: "-74.00604" }, fetch);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe("https://api.weather.gov/points/40.7128,-74.006");
    expect(calls[1]!.url).toBe("https://api.weather.gov/gridpoints/OKX/33,42/forecast/hourly?units=si");
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");
    expect(calls[1]!.headers.get("User-Agent")).toContain("test@example.com");
  });

  it("uses Expires/Cache-Control capped at one hour and defaults to one hour when absent", async () => {
    const body = await forecastJson(getForecast(placeQuery("new-york")));
    expect(body.fetchedAt).toBe(RECORDED_AT.toISOString());
    expect(body.expiresAt).toBe(new Date(Date.parse(hourlyFixtures["new-york"].headers.expires!)).toISOString());

    const fake = nwsFake();
    const longExpiryFetch: typeof fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      if (String(input).includes("/forecast/hourly")) {
        return new Response(await res.text(), {
          status: res.status,
          headers: { "Content-Type": "application/geo+json", "Cache-Control": "public, max-age=7200" },
        });
      }
      return res;
    };
    const capped = await forecastJson(getForecast(placeQuery("new-york"), longExpiryFetch));
    expect(capped.expiresAt).toBe(new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString());

    const noHeadersFetch: typeof fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      if (String(input).includes("/forecast/hourly")) {
        return new Response(await res.text(), {
          status: res.status,
          headers: { "Content-Type": "application/geo+json" },
        });
      }
      return res;
    };
    const defaulted = await forecastJson(getForecast(placeQuery("new-york"), noHeadersFetch));
    expect(defaulted.expiresAt).toBe(new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString());
  });
});

describe("GET /api/forecast: NWS forecast", () => {
  it("returns New York's full forecast with 48 hourly entries, daily forecast, attribution, and leaves out missing fields", async () => {
    const res = await getForecast(placeQuery("new-york"));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);

    expect(body).toMatchObject({
      source: "nws",
      coordinates: { lat: 40.7128, lon: -74.006 },
      timeZone: "America/New_York",
      attribution: {
        text: "National Weather Service",
        url: "https://www.weather.gov/",
      },
    });

    expect(body.current).toEqual({
      time: "2026-11-24T07:00:00.000Z",
      condition: "partly-cloudy",
      isDaylight: isDaylight({ lat: 40.7128, lon: -74.006 }, new Date("2026-11-24T07:00:00.000Z")),
      temperature: 11,
      windSpeed: 6.11,
      windDirection: 315,
      precipitationChance: 0,
      humidity: 52,
    });

    for (const omitted of ["feelsLike", "windGust", "precipitation", "pressure", "cloudCover"]) {
      expect(body.current).not.toHaveProperty(omitted);
    }

    expect(body.hourly).toHaveLength(48);
    expect(body.hourly[0]).toEqual(body.current);
    body.hourly.forEach((hour, i) => {
      expect(Date.parse(hour.time)).toBe(Date.parse("2026-11-24T07:00:00.000Z") + i * HOUR_MS);
    });

    expect(body.daily.length).toBeGreaterThan(5);
    expect(body.daily.length).toBeLessThanOrEqual(10);
    for (const day of body.daily) {
      expect(day).not.toHaveProperty("precipitation");
    }
  });

  it("leaves out the precipitation range on every hour and day", async () => {
    const body = await forecastJson(getForecast(placeQuery("new-york")));
    for (const point of [body.current, ...body.hourly, ...body.daily]) {
      expect(point).not.toHaveProperty("precipitationMin");
      expect(point).not.toHaveProperty("precipitationMax");
    }
  });

  it.each([
    ["anchorage", "America/Anchorage"],
    ["san-juan", "America/Puerto_Rico"],
  ] as const)("parses saved %s response", async (place, tz) => {
    const res = await getForecast(placeQuery(place, tz));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body.source).toBe("nws");
    expect(body.coordinates).toEqual(pointsFixtures[place].coordinates);
    expect(body.hourly).toHaveLength(48);
    expect(body.daily.length).toBeGreaterThan(5);
    expect(body.daily.length).toBeLessThanOrEqual(10);
  });

  it("handles calm wind with empty windDirection and wind speed ranges", async () => {
    const anchorage = await forecastJson(getForecast(placeQuery("anchorage", "America/Anchorage")));
    const calmHour = anchorage.hourly.find((h) => h.windSpeed === 0);
    expect(calmHour).toBeDefined();
    expect(calmHour).not.toHaveProperty("windDirection");

    const rangeFetch = editedNewYorkHourly((periods) => {
      periods[0]!.windSpeed = "10 to 20 km/h";
    });
    const ranged = await forecastJson(getForecast(placeQuery("new-york"), rangeFetch));
    expect(ranged.current.windSpeed).toBe(4.17);
  });

  it("uses isDaylight from solar elevation rather than NWS isDaytime", async () => {
    const flippedFetch = editedNewYorkHourly((periods) => {
      periods[0]!.isDaytime = true;
    });
    const body = await forecastJson(getForecast(placeQuery("new-york"), flippedFetch));
    expect(body.current.isDaylight).toBe(false);
  });

  it("applies light and heavy intensity from shortForecast and maps smoke, haze, and dust", async () => {
    const editedFetch = editedNewYorkHourly((periods) => {
      periods[0]!.icon = "https://api.weather.gov/icons/land/day/rain,40?size=small";
      periods[0]!.shortForecast = "Light Rain";
      periods[1]!.icon = "https://api.weather.gov/icons/land/day/rain,80?size=small";
      periods[1]!.shortForecast = "Heavy Rain";
      periods[2]!.icon = "https://api.weather.gov/icons/land/day/smoke?size=small";
      periods[2]!.shortForecast = "Areas Of Smoke";
      periods[3]!.icon = "https://api.weather.gov/icons/land/day/haze?size=small";
      periods[3]!.shortForecast = "Patchy Haze";
      periods[4]!.icon = "https://api.weather.gov/icons/land/day/dust?size=small";
      periods[4]!.shortForecast = "Blowing Dust";
    });
    const body = await forecastJson(getForecast(placeQuery("new-york"), editedFetch));
    expect(body.hourly[0]?.condition).toBe("light-rain");
    expect(body.hourly[1]?.condition).toBe("heavy-rain");
    expect(body.hourly[2]?.condition).toBe("smoke");
    expect(body.hourly[3]?.condition).toBe("haze");
    expect(body.hourly[4]?.condition).toBe("dust");
  });
});

describe("GET /api/forecast: NWS errors", () => {
  it("answers 422 for a point outside NWS coverage (404 InvalidPoint)", async () => {
    const res = await getForecast(placeQuery("helsinki", "Europe/Helsinki"));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "NWS doesn't cover this place", source: "nws" });
  });

  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["the request is aborted", async () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["/points answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["/points answers with invalid JSON", async () => new Response("<html>Bad Gateway</html>")],
    ["/points omits forecastHourly", async () => new Response(JSON.stringify({ properties: {} }))],
    [
      "/forecast/hourly answers with HTTP 500",
      async (input, init) => {
        if (String(input).includes("/points/")) return nwsFake().fetch(input, init);
        return new Response("Internal Server Error", { status: 500 });
      },
    ],
    [
      "/forecast/hourly answers with truncated JSON",
      async (input, init) => {
        if (String(input).includes("/points/")) return nwsFake().fetch(input, init);
        return new Response(hourlyFixtures["new-york"].body.slice(0, 1000));
      },
    ],
    [
      "/forecast/hourly sends an unknown icon code",
      editedNewYorkHourly((periods) => {
        periods[0]!.icon = "https://api.weather.gov/icons/land/day/meteor?size=small";
      }),
    ],
    [
      "/forecast/hourly sends an unknown wind direction",
      editedNewYorkHourly((periods) => {
        periods[0]!.windDirection = "NORTHISH";
      }),
    ],
    [
      "/forecast/hourly sends an entry that isn't one hour long",
      editedNewYorkHourly((periods) => {
        periods[0]!.endTime = periods[2]!.startTime;
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getForecast(placeQuery("new-york"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "NWS isn't responding", source: "nws" });
  });
});

describe("GET /api/forecast: NWS grid cell caching and conditional revalidation", () => {
  it("caches /points for 24 hours and sends If-Modified-Since on hourly refresh with 304 reuse", async () => {
    let current = new Date(RECORDED_AT);
    const fake = nwsFake();
    const pointCalls: string[] = [];
    const hourlyCalls: { url: string; ifModifiedSince: string | null }[] = [];

    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url.includes("/points/")) {
        pointCalls.push(url);
        return fake.fetch(input, init);
      }
      hourlyCalls.push({ url, ifModifiedSince: headers.get("If-Modified-Since") });
      if (hourlyCalls.length === 1) {
        return fake.fetch(input, init);
      }
      if (hourlyCalls.length === 2) {
        return new Response(null, {
          status: 304,
          headers: {
            "Cache-Control": "public, max-age=7200",
          },
        });
      }
      return fake.fetch(input, init);
    };

    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createMemoryCache(() => current),
        now: () => current,
      }),
    );
    const query = { source: "nws" as const, lat: "40.7128", lon: "-74.006", tz: "America/New_York" };

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;
    expect(pointCalls).toHaveLength(1);
    expect(hourlyCalls).toEqual([
      { url: "https://api.weather.gov/gridpoints/OKX/33,42/forecast/hourly?units=si", ifModifiedSince: null },
    ]);

    current = new Date(Date.parse(first.expiresAt));
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as Forecast;

    expect(pointCalls).toHaveLength(1);
    expect(hourlyCalls).toHaveLength(2);
    expect(hourlyCalls[1]?.ifModifiedSince).toBe(hourlyFixtures["new-york"].headers["last-modified"]);
    expect(second.fetchedAt).toBe(current.toISOString());
    expect(second.expiresAt).toBe(new Date(current.getTime() + HOUR_MS).toISOString());
    expect(second.hourly[0]).toEqual(first.hourly[1]);

    current = new Date(current.getTime() + 20 * 60_000);
    const thirdRes = await client.api.forecast.$get({ query });
    expect(thirdRes.status).toBe(200);
    expect(pointCalls).toHaveLength(1);
    expect(hourlyCalls).toHaveLength(2);

    current = new Date(RECORDED_AT.getTime() + DAY_MS);
    const after24hRes = await client.api.forecast.$get({ query });
    expect(after24hRes.status).toBe(200);
    expect(pointCalls).toHaveLength(2);
    expect(hourlyCalls).toHaveLength(3);
  });
});
