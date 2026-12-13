import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isDaylight } from "../daylight.ts";
import { parseBrightSkyForecast } from "./parse.ts";

const HELGOLAND = { lat: 54.1823, lon: 7.8857 };
const weather = readFileSync(new URL("../../fixtures/brightsky/helgoland.weather.json", import.meta.url), "utf8");
const times = { fetchedAt: new Date("2026-12-09T18:10:00Z"), expiresAt: new Date("2026-12-09T19:10:00Z") };

function parse(body = weather) {
  return parseBrightSkyForecast(body, HELGOLAND, times);
}

function edited(edit: (body: { weather: Record<string, unknown>[]; sources: Record<string, unknown>[] }) => void) {
  const body = JSON.parse(weather) as { weather: Record<string, unknown>[]; sources: Record<string, unknown>[] };
  edit(body);
  return JSON.stringify(body);
}

describe("Bright Sky forecast parsing", () => {
  it("ends each one-hour interval at the record's timestamp and converts K to °C and Pa to hPa", () => {
    const forecast = parse();
    expect(forecast).toMatchObject({
      source: "dwd",
      coordinates: HELGOLAND,
      attribution: { text: "Based on data from Deutscher Wetterdienst" },
      fetchedAt: "2026-12-09T18:10:00.000Z",
      expiresAt: "2026-12-09T19:10:00.000Z",
    });
    expect(forecast.intervals[0]).toEqual({
      time: "2026-12-09T17:00:00.000Z",
      durationHours: 1,
      condition: "overcast",
      isDaylight: isDaylight(HELGOLAND, new Date("2026-12-09T17:00:00.000Z")),
      temperature: 9.2,
      dewPoint: 7.7,
      windSpeed: 9.26,
      windGust: 13.89,
      windDirection: 315,
      precipitation: 0.4,
      precipitationChance: 39,
      cloudCover: 88,
      pressure: 1010.7,
    });
    expect(forecast.intervals).toHaveLength(245);
    expect(forecast.intervals.at(-1)?.time).toBe("2026-12-19T21:00:00.000Z");
    for (const interval of forecast.intervals) {
      expect(interval.durationHours).toBe(1);
    }
  });

  it("gives windy hours the sky from their cloud cover", () => {
    const byTime = new Map(parse().intervals.map((interval) => [interval.time, interval]));
    expect(byTime.get("2026-12-11T03:00:00.000Z")).toMatchObject({ cloudCover: 80, condition: "overcast" });
    expect(byTime.get("2026-12-11T04:00:00.000Z")).toMatchObject({ cloudCover: 79, condition: "partly-cloudy" });
  });

  it("uses forecast records only, never a station observation", () => {
    const body = edited(({ weather: records, sources }) => {
      sources.push({ ...sources[0], id: 6075, observation_type: "current" });
      records.unshift({ ...records[0], source_id: 6075, timestamp: "2026-12-09T17:00:00+00:00", temperature: 300 });
    });
    const forecast = parse(body);
    expect(forecast.intervals[0]?.time).toBe("2026-12-09T17:00:00.000Z");
    expect(forecast.intervals.some((interval) => interval.temperature === 26.85)).toBe(false);
  });

  it("fails on an unknown icon, records out of order and a response without forecast records", () => {
    const failing = [
      edited(({ weather: records }) => {
        records[3]!.icon = "tornado";
      }),
      edited(({ weather: records }) => {
        records[3]!.timestamp = records[2]!.timestamp;
      }),
      edited(({ weather: records }) => {
        records[3]!.temperature = "warm";
      }),
      edited((body) => {
        body.weather = [];
      }),
      edited((body) => {
        body.sources = [];
      }),
    ];
    for (const body of failing) {
      expect(() => parse(body)).toThrow();
    }
  });
});
