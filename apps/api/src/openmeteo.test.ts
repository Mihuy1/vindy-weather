import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Forecast } from "@vindy/core";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const HOUR_MS = 3_600_000;
const FIXTURES = ["berlin", "tokyo", "sao-paulo", "sydney"] as const;
type Place = (typeof FIXTURES)[number];

interface Fixture {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  headers: Record<string, string | null>;
  recordedAt: string;
  body: string;
}

const fixtures = Object.fromEntries(
  FIXTURES.map((place) => {
    const dir = new URL("../../../packages/core/fixtures/openmeteo/", import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(`${place}.meta.json`, dir), "utf8"));
    return [place, { ...meta, body: readFileSync(new URL(`${place}.json`, dir), "utf8") }];
  }),
) as Record<Place, Fixture>;

const RECORDED_AT = new Date(fixtures.berlin.recordedAt);

function openMeteoFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const params = new URL(url).searchParams;
    const lat = params.get("latitude");
    const lon = params.get("longitude");
    const fixture = Object.values(fixtures).find((f) => {
      const fParams = new URL(f.url).searchParams;
      return fParams.get("latitude") === lat && fParams.get("longitude") === lon;
    });
    if (!fixture) throw new Error(`No saved Open-Meteo response for ${lat},${lon}`);
    const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function editedBerlin(edit: (data: { hourly: Record<string, unknown[]> }) => void): typeof fetch {
  const data = JSON.parse(fixtures.berlin.body) as { hourly: Record<string, unknown[]> };
  edit(data);
  const body = JSON.stringify(data);
  const fake = openMeteoFake();
  return async (input, init) => {
    const res = await fake.fetch(input, init);
    return new Response(body, { status: res.status, headers: res.headers });
  };
}

function forecastPath(query: Record<string, string>): string {
  return `/api/forecast?${new URLSearchParams(query)}`;
}

function placeQuery(place: Place, tz = "Europe/Berlin"): Record<string, string> {
  const { lat, lon } = fixtures[place].coordinates;
  return { source: "openmeteo", lat: String(lat), lon: String(lon), tz };
}

async function forecastJson(res: Response | Promise<Response>): Promise<Forecast> {
  return (await (await res).json()) as Forecast;
}

async function getForecast(query: Record<string, string>, fetch = openMeteoFake().fetch, now = RECORDED_AT) {
  return createApp({ config, fetch, now: () => now }).request(forecastPath(query));
}

function localDate(time: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(time));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/forecast: the Open-Meteo request", () => {
  it("rounds coordinates to 4 decimals and sends the expected query parameters", async () => {
    const { fetch, calls } = openMeteoFake();
    const res = await getForecast({ ...placeQuery("berlin"), lat: "52.52004", lon: "13.40497" }, fetch);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(fixtures.berlin.url);
    const params = new URL(calls[0]!.url).searchParams;
    expect(params.get("latitude")).toBe("52.52");
    expect(params.get("longitude")).toBe("13.405");
    expect(params.get("past_hours")).toBe("25");
    expect(params.get("forecast_hours")).toBe("264");
    expect(params.get("timeformat")).toBe("unixtime");
    expect(params.get("wind_speed_unit")).toBe("ms");
    expect(params.has("forecast_days")).toBe(false);
    expect(params.has("timezone")).toBe(false);
    expect(params.get("hourly")?.split(",")).toEqual([
      "weather_code",
      "temperature_2m",
      "apparent_temperature",
      "wind_speed_10m",
      "wind_gusts_10m",
      "wind_direction_10m",
      "precipitation",
      "precipitation_probability",
      "relative_humidity_2m",
      "pressure_msl",
      "cloud_cover",
      "is_day",
    ]);
  });

  it("sends a User-Agent containing the operator's contact", async () => {
    const { fetch, calls } = openMeteoFake();
    await getForecast(placeQuery("berlin"), fetch);
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");
  });

  it("sets expiry to one hour after fetching", async () => {
    const body = await forecastJson(getForecast(placeQuery("berlin")));
    expect(body.fetchedAt).toBe(RECORDED_AT.toISOString());
    expect(body.expiresAt).toBe(new Date(RECORDED_AT.getTime() + HOUR_MS).toISOString());
  });
});

describe("GET /api/forecast: Open-Meteo forecast", () => {
  it("returns Berlin's forecast in the common format", async () => {
    const res = await getForecast(placeQuery("berlin"));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body).toMatchObject({
      source: "openmeteo",
      coordinates: { lat: 52.52, lon: 13.405 },
      timeZone: "Europe/Berlin",
      attribution: {
        text: "Weather data by Open-Meteo.com",
        url: "https://open-meteo.com/",
      },
    });
    expect(body.current).toEqual({
      time: "2026-11-24T07:00:00.000Z",
      condition: "overcast",
      isDaylight: true,
      temperature: 1,
      feelsLike: -2.7,
      windSpeed: 2.77,
      windGust: 6.2,
      windDirection: 296,
      precipitation: 0,
      precipitationChance: 0,
      humidity: 86,
      pressure: 1025.5,
      cloudCover: 94,
    });
  });

  it("leaves out the precipitation range on every hour and day", async () => {
    const body = await forecastJson(getForecast(placeQuery("berlin")));
    for (const point of [body.current, ...body.hourly, ...body.daily]) {
      expect(point).not.toHaveProperty("precipitationMin");
      expect(point).not.toHaveProperty("precipitationMax");
    }
  });

  it("returns 48 hourly entries starting with the current hour", async () => {
    const body = await forecastJson(getForecast(placeQuery("berlin")));
    expect(body.hourly).toHaveLength(48);
    expect(body.hourly[0]).toEqual(body.current);
    const startMs = Date.parse(body.current.time);
    body.hourly.forEach((hour, i) => {
      expect(Date.parse(hour.time)).toBe(startMs + i * HOUR_MS);
    });
  });

  it("returns up to 10 daily entries with today covering the whole local day", async () => {
    const body = await forecastJson(getForecast(placeQuery("berlin")));
    expect(body.daily.length).toBeGreaterThan(0);
    expect(body.daily.length).toBeLessThanOrEqual(10);
    const today = localDate(RECORDED_AT.toISOString(), "Europe/Berlin");
    expect(body.daily[0]?.date).toBe(today);

    const midnight = new Date("2026-11-23T23:00:00Z");
    const fromMidnight = await forecastJson(getForecast(placeQuery("berlin"), undefined, midnight));
    const todayHours = fromMidnight.hourly.filter((h) => localDate(h.time, "Europe/Berlin") === today);
    expect(todayHours).toHaveLength(24);
    const temperatures = todayHours.map((h) => h.temperature!);
    expect(body.daily[0]?.temperatureMin).toBe(Math.min(...temperatures));
    expect(body.daily[0]?.temperatureMax).toBe(Math.max(...temperatures));
  });

  it("sets daylight from is_day", async () => {
    const berlin = await forecastJson(getForecast(placeQuery("berlin")));
    expect(berlin.hourly.some((h) => h.isDaylight === true)).toBe(true);
    expect(berlin.hourly.some((h) => h.isDaylight === false)).toBe(true);

    const saoPaulo = await forecastJson(getForecast(placeQuery("sao-paulo", "America/Sao_Paulo")));
    expect(saoPaulo.current.isDaylight).toBe(false);
  });

  it.each([
    ["tokyo", "Asia/Tokyo"],
    ["sao-paulo", "America/Sao_Paulo"],
    ["sydney", "Australia/Sydney"],
  ] as const)("parses %s", async (place, tz) => {
    const res = await getForecast(placeQuery(place, tz));
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body.source).toBe("openmeteo");
    expect(body.coordinates).toEqual(fixtures[place].coordinates);
    expect(body.hourly).toHaveLength(48);
    expect(body.daily).toHaveLength(10);
  });

  it("drops trailing hours with null values", async () => {
    const fetch = editedBerlin((data) => {
      const len = data.hourly.time!.length;
      for (const [key, column] of Object.entries(data.hourly)) {
        if (key === "time" || key === "is_day") continue;
        column[len - 1] = null;
        if (key === "weather_code" || key === "precipitation") {
          column[len - 2] = null;
        }
      }
    });
    const res = await getForecast(placeQuery("berlin"), fetch);
    expect(res.status).toBe(200);
    const body = await forecastJson(res);
    expect(body.hourly).toHaveLength(48);
    expect(body.daily).toHaveLength(10);
  });

  it("leaves out fields whose values are null without affecting other fields", async () => {
    const fetch = editedBerlin((data) => {
      data.hourly.relative_humidity_2m![27] = null;
      data.hourly.precipitation_probability![27] = null;
    });
    const body = await forecastJson(getForecast(placeQuery("berlin"), fetch));
    const hour = body.hourly[2]!;
    expect(hour).not.toHaveProperty("humidity");
    expect(hour).not.toHaveProperty("precipitationChance");
    expect(hour.temperature).toEqual(expect.any(Number));
    expect(hour.pressure).toEqual(expect.any(Number));
    expect(body.hourly[1]!.humidity).toEqual(expect.any(Number));
  });

  it("caches the forecast for one hour across repeated requests", async () => {
    let current = new Date(RECORDED_AT);
    const { fetch, calls } = openMeteoFake();
    const app = createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current });

    const first = await app.request(forecastPath(placeQuery("berlin")));
    expect(first.status).toBe(200);

    current = new Date(RECORDED_AT.getTime() + 30 * 60_000);
    const second = await app.request(forecastPath(placeQuery("berlin", "UTC")));
    expect(second.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});

describe("GET /api/forecast: Open-Meteo errors", () => {
  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["the request is aborted", async () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["Open-Meteo answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["Open-Meteo answers with HTTP 429", async () => new Response("Too Many Requests", { status: 429 })],
    ["Open-Meteo answers with a junk body", async () => new Response("<html>Service temporarily unavailable</html>")],
    ["Open-Meteo answers with cut-off JSON", async () => new Response(fixtures.berlin.body.slice(0, 500))],
    [
      "Open-Meteo returns an unknown WMO code",
      editedBerlin((data) => {
        data.hourly.weather_code![25] = 42;
      }),
    ],
    [
      "Open-Meteo returns a null hour inside the forecast",
      editedBerlin((data) => {
        for (const [key, column] of Object.entries(data.hourly)) {
          if (key === "time" || key === "is_day") continue;
          column[30] = null;
        }
      }),
    ],
    [
      "Open-Meteo returns a null weather_code inside the forecast",
      editedBerlin((data) => {
        data.hourly.weather_code![30] = null;
      }),
    ],
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getForecast(placeQuery("berlin"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });
  });

  it("answers 500 when Open-Meteo rejects the request with HTTP 400", async () => {
    const res = await getForecast(
      placeQuery("berlin"),
      async () => new Response(JSON.stringify({ error: true, reason: "Invalid parameter" }), { status: 400 }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong" });
  });
});
