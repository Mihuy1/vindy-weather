import { readFileSync } from "node:fs";
import { testClient } from "hono/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Forecast } from "@vindy/core";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const HOUR_MS = 3_600_000;
const FIXTURES = ["oslo", "tromso", "helsinki", "new-york"] as const;
type Place = (typeof FIXTURES)[number];

interface MetnoFixture {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  headers: {
    expires: string | null;
    "last-modified": string | null;
  };
  recordedAt: string;
  body: string;
}

const fixtures = Object.fromEntries(
  FIXTURES.map((place) => {
    const dir = new URL("../../../packages/core/fixtures/metno/", import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(`${place}.meta.json`, dir), "utf8"));
    return [place, { ...meta, body: readFileSync(new URL(`${place}.json`, dir), "utf8") }];
  }),
) as Record<Place, MetnoFixture>;

const RECORDED_AT = new Date(fixtures.oslo.recordedAt);

function metnoFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const parsed = new URL(url);
    const lat = parsed.searchParams.get("lat");
    const lon = parsed.searchParams.get("lon");
    const fixture = Object.values(fixtures).find((f) => {
      const fUrl = new URL(f.url);
      return fUrl.searchParams.get("lat") === lat && fUrl.searchParams.get("lon") === lon;
    });
    if (!fixture) throw new Error(`No saved MET Norway response for lat=${lat}&lon=${lon}`);
    const headers = new Headers({ "Content-Type": "application/json" });
    if (fixture.headers.expires) headers.set("Expires", fixture.headers.expires);
    if (fixture.headers["last-modified"]) headers.set("Last-Modified", fixture.headers["last-modified"]);
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function editedOslo(edit: (data: Record<string, unknown>) => void): typeof fetch {
  return editedMetno("oslo", edit);
}

function editedMetno(place: Place, edit: (data: Record<string, unknown>) => void): typeof fetch {
  const parsed = JSON.parse(fixtures[place].body) as Record<string, unknown>;
  edit(parsed);
  const edited = JSON.stringify(parsed);
  const fake = metnoFake();
  return async (input, init) => {
    const res = await fake.fetch(input, init);
    return new Response(edited, { status: res.status, headers: res.headers });
  };
}

function placeQuery(place: Place, tz = "Europe/Oslo"): Record<string, string> {
  const { lat, lon } = fixtures[place].coordinates;
  return { source: "metno", lat: String(lat), lon: String(lon), tz };
}

function forecastPath(query: Record<string, string>): string {
  return `/api/forecast?${new URLSearchParams(query)}`;
}

async function forecastJson(res: Response | Promise<Response>): Promise<Forecast> {
  return (await (await res).json()) as Forecast;
}

async function getForecast(query: Record<string, string>, fetch = metnoFake().fetch, now = RECORDED_AT) {
  return createApp({ config, fetch, now: () => now }).request(forecastPath(query));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/forecast: MET Norway request and etiquette", () => {
  it("requests Locationforecast 2.0 /complete without altitude, with coordinates rounded to 4 decimals and User-Agent", async () => {
    const { fetch, calls } = metnoFake();
    const res = await getForecast({ ...placeQuery("oslo"), lat: "59.91394", lon: "10.75216" }, fetch);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe("https://api.met.no/weatherapi/locationforecast/2.0/complete");
    expect(url.searchParams.get("lat")).toBe("59.9139");
    expect(url.searchParams.get("lon")).toBe("10.7522");
    expect(url.searchParams.has("altitude")).toBe(false);
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");
  });

  it("uses the Expires header when it is within one hour", async () => {
    const body = await forecastJson(getForecast(placeQuery("oslo")));
    expect(body.fetchedAt).toBe(RECORDED_AT.toISOString());
    expect(body.expiresAt).toBe(new Date(Date.parse(fixtures.oslo.headers.expires!)).toISOString());
  });

  it("caps Expires at one hour when MET Norway sends a longer expiry", async () => {
    const fake = metnoFake();
    const longExpiry = new Date(RECORDED_AT.getTime() + 3 * HOUR_MS).toUTCString();
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      return new Response(await res.text(), {
        status: res.status,
        headers: { "Content-Type": "application/json", Expires: longExpiry },
      });
    };
    const body = await forecastJson(getForecast(placeQuery("oslo"), fetch));
    expect(body.expiresAt).toBe(new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString());
  });

  it("defaults expiry to one hour when Expires is absent", async () => {
    const fake = metnoFake();
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const res = await fake.fetch(input, init);
      return new Response(await res.text(), {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      });
    };
    const body = await forecastJson(getForecast(placeQuery("oslo"), fetch));
    expect(body.expiresAt).toBe(new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString());
  });
});

describe("GET /api/forecast: MET Norway forecast", () => {
  it("returns Oslo's full forecast with 48 hourly entries, feels-like, attribution, and daily forecast including 6-hour days", async () => {
    const res = await getForecast(placeQuery("oslo"));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);

    expect(body).toMatchObject({
      source: "metno",
      coordinates: { lat: 59.9139, lon: 10.7522 },
      timeZone: "Europe/Oslo",
      attribution: {
        text: "Data from MET Norway",
        url: "https://api.met.no/doc/License",
      },
    });

    expect(body.current).toEqual({
      time: "2026-11-24T07:00:00.000Z",
      condition: "clear",
      isDaylight: false,
      temperature: -4.3,
      feelsLike: -4.3,
      windSpeed: 1,
      windGust: 1.6,
      windDirection: 161,
      precipitation: 0,
      precipitationMin: 0,
      precipitationMax: 0,
      precipitationChance: 0,
      humidity: 72.8,
      pressure: 1028.9,
      cloudCover: 0,
    });

    expect(body.hourly).toHaveLength(48);
    expect(body.hourly[0]).toEqual(body.current);
    body.hourly.forEach((hour, i) => {
      expect(Date.parse(hour.time)).toBe(Date.parse("2026-11-24T07:00:00.000Z") + i * HOUR_MS);
    });

    expect(body.daily.length).toBeGreaterThan(5);
    expect(body.daily.length).toBeLessThanOrEqual(10);
    expect(body.daily[0]?.date).toBe("2026-11-24");

    const sixHourDay = body.daily.find((d) => d.date === "2026-11-29");
    expect(sixHourDay).toBeDefined();
    expect(sixHourDay?.temperatureMin).toBe(0.9);
    expect(sixHourDay?.temperatureMax).toBe(1.7);
  });

  it.each([
    ["tromso", "Europe/Oslo"],
    ["helsinki", "Europe/Helsinki"],
    ["new-york", "America/New_York"],
  ] as const)("parses saved %s response", async (place, tz) => {
    const res = await getForecast(placeQuery(place, tz));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body.source).toBe("metno");
    expect(body.coordinates).toEqual(fixtures[place].coordinates);
    expect(body.hourly).toHaveLength(48);
    expect(body.daily.length).toBeGreaterThan(5);
    expect(body.daily.length).toBeLessThanOrEqual(10);
  });

  it("returns MET Norway's precipitation range on each hour, as the source sends it", async () => {
    type Details = Record<string, number>;
    const timeseries = (
      JSON.parse(fixtures.tromso.body) as {
        properties: { timeseries: { time: string; data: { next_1_hours?: { details: Details } } }[] };
      }
    ).properties.timeseries;
    const sourceHours = new Map(
      timeseries.map((entry) => [new Date(entry.time).toISOString(), entry.data.next_1_hours?.details]),
    );

    const body = await forecastJson(getForecast(placeQuery("tromso")));
    expect(body.hourly).toHaveLength(48);
    for (const hour of body.hourly) {
      const details = sourceHours.get(hour.time);
      expect(details, hour.time).toBeDefined();
      expect(hour.precipitationMin, hour.time).toBe(details!.precipitation_amount_min);
      expect(hour.precipitationMax, hour.time).toBe(details!.precipitation_amount_max);
    }
    expect(body.hourly.some((hour) => (hour.precipitationMax ?? 0) > 0)).toBe(true);
    expect(body.current).toMatchObject({ precipitationMin: body.hourly[0]!.precipitationMin });
  });

  it("leaves the daily forecast unchanged by the precipitation range", async () => {
    const withRange = await forecastJson(getForecast(placeQuery("tromso")));
    const fetch = editedMetno("tromso", (doc) => {
      const timeseries = (doc.properties as { timeseries: { data: Record<string, { details?: Record<string, unknown> }> }[] }).timeseries;
      for (const entry of timeseries) {
        for (const block of Object.values(entry.data)) {
          delete block.details?.precipitation_amount_min;
          delete block.details?.precipitation_amount_max;
        }
      }
    });
    const withoutRange = await forecastJson(getForecast(placeQuery("tromso"), fetch));
    expect(withoutRange.current).not.toHaveProperty("precipitationMin");
    expect(withoutRange.current).not.toHaveProperty("precipitationMax");
    expect(withRange.daily).toEqual(withoutRange.daily);
    for (const day of withRange.daily) {
      expect(day).not.toHaveProperty("precipitationMin");
      expect(day).not.toHaveProperty("precipitationMax");
    }
  });

  it("leaves out absent fields in non-Nordic and edited responses", async () => {
    const ny = await forecastJson(getForecast(placeQuery("new-york", "America/New_York")));
    expect(ny.current).not.toHaveProperty("windGust");
    expect(ny.current).not.toHaveProperty("precipitationChance");
    expect(ny.current.feelsLike).toBe(5.8);
    expect(ny.current.temperature).toBe(8.5);

    const fetch = editedOslo((doc) => {
      const timeseries = (doc.properties as { timeseries: Array<{ data: { instant: { details: Record<string, unknown> } } }> }).timeseries;
      const details = timeseries[0]!.data.instant.details;
      delete details.apparent_air_temperature;
      delete details.relative_humidity;
      delete details.air_pressure_at_sea_level;
      delete details.cloud_area_fraction;
      delete details.wind_speed_of_gust;
    });
    const edited = await forecastJson(getForecast(placeQuery("oslo"), fetch));
    expect(edited.current).not.toHaveProperty("feelsLike");
    expect(edited.current).not.toHaveProperty("humidity");
    expect(edited.current).not.toHaveProperty("pressure");
    expect(edited.current).not.toHaveProperty("cloudCover");
    expect(edited.current).not.toHaveProperty("windGust");
    expect(edited.current.temperature).toBe(-4.3);
  });
  it("takes daylight from the sun for source symbols without a day, night or polar twilight suffix", async () => {
    const fetch = editedOslo((doc) => {
      const timeseries = (doc.properties as { timeseries: Array<{ time: string; data: { next_1_hours: { summary: { symbol_code: string } } } }> }).timeseries;
      for (const entry of timeseries.slice(0, 24)) {
        entry.data.next_1_hours.summary.symbol_code = "cloudy";
      }
    });
    const body = await forecastJson(getForecast(placeQuery("oslo"), fetch));
    const byTime = new Map(body.hourly.map((hour) => [hour.time, hour]));
    expect(byTime.get("2026-11-24T07:00:00.000Z")).toMatchObject({ condition: "overcast", isDaylight: false });
    expect(byTime.get("2026-11-24T11:00:00.000Z")).toMatchObject({ condition: "overcast", isDaylight: true });
    expect(byTime.get("2026-11-24T20:00:00.000Z")).toMatchObject({ condition: "overcast", isDaylight: false });
  });

  it("drops a trailing run of entries without a forecast interval", async () => {
    const fetch = editedOslo((doc) => {
      const timeseries = (doc.properties as { timeseries: Array<{ data: Record<string, unknown> }> }).timeseries;
      const last = timeseries.length - 1;
      delete timeseries[last - 1]!.data.next_1_hours;
      delete timeseries[last - 1]!.data.next_6_hours;
    });
    const res = await getForecast(placeQuery("oslo"), fetch);
    expect(res.status).toBe(200);
  });
});

describe("GET /api/forecast: MET Norway errors", () => {
  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["the request is aborted", async () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["MET Norway answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["MET Norway answers with HTTP 403", async () => new Response("Forbidden", { status: 403 })],
    ["MET Norway answers with invalid JSON", async () => new Response("<html>Bad Gateway</html>")],
    ["MET Norway answers with truncated JSON", async () => new Response(fixtures.oslo.body.slice(0, 1000))],
    ["MET Norway answers with an empty timeseries", async () => new Response(JSON.stringify({ properties: { timeseries: [] } }))],
    [
      "MET Norway sends an unknown symbol_code",
      editedOslo((doc) => {
        const timeseries = (doc.properties as { timeseries: Array<{ data: { next_1_hours: { summary: { symbol_code: string } } } }> }).timeseries;
        timeseries[0]!.data.next_1_hours.summary.symbol_code = "meteor_day";
      }),
    ],
    [
      "MET Norway omits interval symbols before the last entry",
      editedOslo((doc) => {
        const timeseries = (doc.properties as { timeseries: Array<{ data: Record<string, unknown> }> }).timeseries;
        delete timeseries[2]!.data.next_1_hours;
        delete timeseries[2]!.data.next_6_hours;
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getForecast(placeQuery("oslo"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "MET Norway isn't responding", source: "metno" });
  });
});

describe("GET /api/forecast: MET Norway conditional revalidation", () => {
  it("sends If-Modified-Since after expiry and reuses the previous forecast on 304 with a new capped expiry", async () => {
    let current = new Date(RECORDED_AT);
    const seenIfModifiedSince: (string | null)[] = [];
    const fake = metnoFake();
    let calls = 0;

    const fetch: typeof globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      seenIfModifiedSince.push(headers.get("If-Modified-Since"));
      calls += 1;
      if (calls === 1) {
        return fake.fetch(input, init);
      }
      return new Response(null, {
        status: 304,
        headers: {
          Expires: new Date(current.getTime() + 2 * HOUR_MS).toUTCString(),
        },
      });
    };

    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createMemoryCache(() => current),
        now: () => current,
      }),
    );
    const query = { source: "metno" as const, lat: "59.9139", lon: "10.7522", tz: "Europe/Oslo" };

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;
    expect(seenIfModifiedSince).toEqual([null]);
    expect(first.expiresAt).toBe(new Date(Date.parse(fixtures.oslo.headers.expires!)).toISOString());

    current = new Date(Date.parse(first.expiresAt));
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as Forecast;

    expect(seenIfModifiedSince).toEqual([null, fixtures.oslo.headers["last-modified"]]);
    expect(second.current).toEqual(first.current);
    expect(second.fetchedAt).toBe(current.toISOString());
    expect(second.expiresAt).toBe(new Date(current.getTime() + HOUR_MS).toISOString());

    current = new Date(current.getTime() + 20 * 60_000);
    const thirdRes = await client.api.forecast.$get({ query });
    expect(thirdRes.status).toBe(200);
    expect(seenIfModifiedSince).toHaveLength(2);
  });
});
