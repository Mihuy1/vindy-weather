import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Forecast } from "@vindy/core";
import { createApp } from "./app.ts";

const config = { contact: "test@example.com" };
const FIXTURES = ["berlin"] as const;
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


beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/forecast: the Open-Meteo request", () => {
  it("asks for the saved query with coordinates rounded to 4 decimals", async () => {
    const { fetch, calls } = openMeteoFake();
    const res = await getForecast({ ...placeQuery("berlin"), lat: "52.52004", lon: "13.40497" }, fetch);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(fixtures.berlin.url);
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

  it("takes daylight from is_day, even where it disagrees with the sun", async () => {
    const fetch = editedBerlin((data) => {
      data.hourly.is_day![25] = 0;
      data.hourly.is_day![37] = 1;
    });
    const body = await forecastJson(getForecast(placeQuery("berlin"), fetch));
    expect(body.hourly[0]).toMatchObject({ time: "2026-11-24T07:00:00.000Z", isDaylight: false });
    expect(body.hourly[12]).toMatchObject({ time: "2026-11-24T19:00:00.000Z", isDaylight: true });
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

});

describe("GET /api/forecast: Open-Meteo errors", () => {
  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["Open-Meteo answers with HTTP 429", async () => new Response("Too Many Requests", { status: 429 })],
    ["Open-Meteo answers with a junk body", async () => new Response("<html>Service temporarily unavailable</html>")],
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
  ];

  it.each(failures)("answers 502 when %s", async (_case, fetch) => {
    const res = await getForecast(placeQuery("berlin"), fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });
  });

});
