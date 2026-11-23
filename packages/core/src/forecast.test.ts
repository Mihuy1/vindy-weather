import { describe, expect, it } from "vitest";
import { buildForecast } from "./forecast.ts";
import type { HourlyPoint, SourceForecast } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

function source(start: string, count: number): SourceForecast {
  const startMs = Date.parse(start);
  const hours: HourlyPoint[] = Array.from({ length: count }, (_, i) => ({
    time: new Date(startMs + i * HOUR_MS).toISOString(),
    condition: "clear",
    temperature: i,
  }));
  return {
    source: "fmi",
    coordinates: { lat: 60.1699, lon: 24.9384 },
    hours,
    attribution: { text: "Finnish Meteorological Institute", url: "https://en.ilmatieteenlaitos.fi/" },
    fetchedAt: "2026-01-15T09:55:00.000Z",
    expiresAt: "2026-01-15T10:55:00.000Z",
  };
}

describe("buildForecast", () => {
  const forecastSource = source("2026-01-15T08:00:00Z", 100);

  it("takes the hour containing now as the current hour", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.current.time).toBe("2026-01-15T10:00:00.000Z");
  });

  it("takes an hour starting exactly now as the current hour", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T10:00:00Z"));
    expect(forecast.current.time).toBe("2026-01-15T10:00:00.000Z");
  });

  it("takes the first hour when now is before the forecast starts", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T07:15:00Z"));
    expect(forecast.current.time).toBe("2026-01-15T08:00:00.000Z");
    expect(forecast.hourly[0]!.time).toBe("2026-01-15T08:00:00.000Z");
  });

  it("gives 48 hours starting with the current hour", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.hourly).toHaveLength(48);
    expect(forecast.hourly[0]).toEqual(forecast.current);
    expect(forecast.hourly[47]!.time).toBe("2026-01-17T09:00:00.000Z");
  });

  it("gives the hours that are left when fewer than 48 remain", () => {
    const forecast = buildForecast(source("2026-01-15T08:00:00Z", 10), "Europe/Helsinki", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.hourly).toHaveLength(8);
  });

  it("keeps today's past hours in today's daily row", () => {
    // 08:00Z on 2026-01-15 is 10:00 in Helsinki; temperature counts up from 0 by hour. Today runs to 21:00Z.
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T18:30:00Z"));
    expect(forecast.current.time).toBe("2026-01-15T18:00:00.000Z");
    expect(forecast.daily[0]).toMatchObject({ date: "2026-01-15", temperatureMin: 0, temperatureMax: 13 });
  });

  it("drops a whole past day from the daily forecast", () => {
    // 2026-01-15T22:00Z is midnight in Helsinki, so 2026-01-15 is entirely in the past.
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T22:00:00Z"));
    expect(forecast.daily[0]!.date).toBe("2026-01-16");
  });

  it("gives every remaining day in the place's time zone", () => {
    // Hours run to 2026-01-19T11:00Z: 13:00 in Helsinki, 00:00 on 2026-01-20 in Auckland.
    const forecast = buildForecast(forecastSource, "Pacific/Auckland", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.daily.map((d) => d.date)).toEqual([
      "2026-01-15",
      "2026-01-16",
      "2026-01-17",
      "2026-01-18",
      "2026-01-19",
      "2026-01-20",
    ]);
  });

  it("copies the source's details and sets the time zone", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T10:30:00Z"));
    expect(forecast).toMatchObject({
      source: "fmi",
      coordinates: forecastSource.coordinates,
      timeZone: "Europe/Helsinki",
      attribution: forecastSource.attribution,
      fetchedAt: forecastSource.fetchedAt,
      expiresAt: forecastSource.expiresAt,
    });
  });

  it("throws when the whole forecast is in the past", () => {
    // The last hour starts 2026-01-15T17:00Z and ends 18:00Z.
    const old = source("2026-01-15T08:00:00Z", 10);
    expect(() => buildForecast(old, "Europe/Helsinki", new Date("2026-01-15T18:00:00Z"))).toThrow(Error);
    expect(buildForecast(old, "Europe/Helsinki", new Date("2026-01-15T17:59:00Z")).current.time).toBe(
      "2026-01-15T17:00:00.000Z",
    );
  });

  it("throws when the source has no hours", () => {
    expect(() => buildForecast(source("2026-01-15T08:00:00Z", 0), "Europe/Helsinki", new Date())).toThrow(Error);
  });
});
