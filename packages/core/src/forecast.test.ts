import { describe, expect, it } from "vitest";
import { buildForecast } from "./forecast.ts";
import type { ForecastInterval, SourceForecast } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

function sourceFromIntervals(intervals: ForecastInterval[]): SourceForecast {
  return {
    source: "fmi",
    coordinates: { lat: 60.1699, lon: 24.9384 },
    intervals,
    attribution: { text: "Finnish Meteorological Institute", url: "https://en.ilmatieteenlaitos.fi/" },
    fetchedAt: "2026-01-15T09:55:00.000Z",
    expiresAt: "2026-01-15T10:55:00.000Z",
  };
}

function source(start: string, count: number): SourceForecast {
  const startMs = Date.parse(start);
  const intervals: ForecastInterval[] = Array.from({ length: count }, (_, i) => ({
    time: new Date(startMs + i * HOUR_MS).toISOString(),
    durationHours: 1,
    condition: "clear",
    temperature: i,
  }));
  return sourceFromIntervals(intervals);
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

  it("gives 48 hours starting with the current hour and omits durationHours from current and hourly", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.hourly).toHaveLength(48);
    expect(forecast.hourly[0]).toEqual(forecast.current);
    expect(forecast.hourly[47]!.time).toBe("2026-01-17T09:00:00.000Z");
    expect(forecast.current).not.toHaveProperty("durationHours");
    for (const point of forecast.hourly) {
      expect(point).not.toHaveProperty("durationHours");
    }
  });

  it("gives the hours that are left when fewer than 48 remain", () => {
    const forecast = buildForecast(
      source("2026-01-15T08:00:00Z", 10),
      "Europe/Helsinki",
      new Date("2026-01-15T10:30:00Z"),
    );
    expect(forecast.hourly).toHaveLength(8);
  });

  it("never includes intervals longer than one hour in current or hourly while keeping them in daily", () => {
    const startMs = Date.parse("2026-01-15T08:00:00Z");
    const oneHour: ForecastInterval[] = Array.from({ length: 10 }, (_, i) => ({
      time: new Date(startMs + i * HOUR_MS).toISOString(),
      durationHours: 1,
      condition: "clear",
      temperature: i,
    }));
    const multiHour: ForecastInterval[] = [
      {
        time: new Date(startMs + 10 * HOUR_MS).toISOString(),
        durationHours: 3,
        condition: "partly-cloudy",
        temperature: 12,
      },
      {
        time: new Date(startMs + 13 * HOUR_MS).toISOString(),
        durationHours: 6,
        condition: "rain",
        temperature: 15,
      },
      {
        time: new Date(startMs + 19 * HOUR_MS).toISOString(),
        durationHours: 12,
        condition: "snow",
        temperature: 2,
      },
    ];
    const forecast = buildForecast(
      sourceFromIntervals([...oneHour, ...multiHour]),
      "UTC",
      new Date("2026-01-15T10:30:00Z"),
    );
    expect(forecast.current.time).toBe("2026-01-15T10:00:00.000Z");
    expect(forecast.hourly).toHaveLength(8);
    expect(forecast.hourly.at(-1)!.time).toBe("2026-01-15T17:00:00.000Z");
    expect(forecast.daily.map((d) => d.date)).toEqual(["2026-01-15", "2026-01-16"]);
    expect(forecast.daily[1]!.condition).toBe("snow");
  });

  it("throws when only intervals longer than one hour remain at or after now", () => {
    const onlySixHour = sourceFromIntervals([
      { time: "2026-01-15T06:00:00.000Z", durationHours: 6, condition: "clear", temperature: 1 },
      { time: "2026-01-15T12:00:00.000Z", durationHours: 6, condition: "clear", temperature: 2 },
    ]);
    expect(() => buildForecast(onlySixHour, "UTC", new Date("2026-01-15T10:30:00Z"))).toThrow(Error);
  });

  it("keeps today's past hours in today's daily row", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T18:30:00Z"));
    expect(forecast.current.time).toBe("2026-01-15T18:00:00.000Z");
    expect(forecast.daily[0]).toMatchObject({ date: "2026-01-15", temperatureMin: 0, temperatureMax: 13 });
  });

  it("drops a whole past day from the daily forecast", () => {
    const forecast = buildForecast(forecastSource, "Europe/Helsinki", new Date("2026-01-15T22:00:00Z"));
    expect(forecast.daily[0]!.date).toBe("2026-01-16");
  });

  it("caps daily at 10 days including today even when past days are present", () => {
    const thirteenDays = source("2026-01-14T00:00:00Z", 13 * 24);
    const forecast = buildForecast(thirteenDays, "UTC", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.daily).toHaveLength(10);
    expect(forecast.daily[0]!.date).toBe("2026-01-15");
    expect(forecast.daily[9]!.date).toBe("2026-01-24");
  });

  it("gives every remaining day in the place's time zone", () => {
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
    const old = source("2026-01-15T08:00:00Z", 10);
    expect(() => buildForecast(old, "Europe/Helsinki", new Date("2026-01-15T18:00:00Z"))).toThrow(Error);
    expect(buildForecast(old, "Europe/Helsinki", new Date("2026-01-15T17:59:00Z")).current.time).toBe(
      "2026-01-15T17:00:00.000Z",
    );
  });

  it("throws when the source has no intervals", () => {
    expect(() => buildForecast(source("2026-01-15T08:00:00Z", 0), "Europe/Helsinki", new Date())).toThrow(Error);
  });

  it("excludes today's past intervals, yesterday and days past the 10-day cap from intervals while keeping the interval containing now", () => {
    const fourteenDays = source("2026-01-14T00:00:00Z", 14 * 24);
    const forecast = buildForecast(fourteenDays, "Europe/Helsinki", new Date("2026-01-15T12:30:00Z"));
    expect(forecast.daily).toHaveLength(10);
    expect(forecast.daily[0]).toMatchObject({ date: "2026-01-15", temperatureMin: 22, temperatureMax: 45 });
    expect(forecast.intervals[0]!.time).toBe("2026-01-15T12:00:00.000Z");
    expect(forecast.intervals.at(-1)!.time).toBe("2026-01-24T21:00:00.000Z");
    expect(forecast.intervals).toHaveLength(10 + 9 * 24);
  });

  it("drops an interval ending exactly at now and keeps an interval starting at now", () => {
    const forecast = buildForecast(forecastSource, "UTC", new Date("2026-01-15T10:00:00Z"));
    expect(forecast.intervals[0]!.time).toBe("2026-01-15T10:00:00.000Z");
  });

  it("drops past multi-hour intervals and keeps a multi-hour interval containing now", () => {
    const mixed = sourceFromIntervals([
      { time: "2026-01-15T06:00:00.000Z", durationHours: 3, condition: "overcast", temperature: 0 },
      { time: "2026-01-15T09:00:00.000Z", durationHours: 3, condition: "partly-cloudy", temperature: 1 },
      { time: "2026-01-15T10:00:00.000Z", durationHours: 1, condition: "clear", temperature: 2 },
      { time: "2026-01-16T00:00:00.000Z", durationHours: 6, condition: "rain", temperature: 3 },
    ]);
    const forecast = buildForecast(mixed, "UTC", new Date("2026-01-15T10:30:00Z"));
    expect(forecast.intervals.map((interval) => interval.time)).toEqual([
      "2026-01-15T09:00:00.000Z",
      "2026-01-15T10:00:00.000Z",
      "2026-01-16T00:00:00.000Z",
    ]);
  });

  it("preserves durationHours across multi-hour intervals in forecast.intervals", () => {
    const multiDay = sourceFromIntervals([
      { time: "2026-01-15T08:00:00.000Z", durationHours: 1, condition: "clear", temperature: 1 },
      { time: "2026-01-15T09:00:00.000Z", durationHours: 3, condition: "partly-cloudy", temperature: 2 },
      { time: "2026-01-16T00:00:00.000Z", durationHours: 6, condition: "overcast", temperature: 3 },
      { time: "2026-01-17T00:00:00.000Z", durationHours: 12, condition: "rain", temperature: 4 },
    ]);
    const forecast = buildForecast(multiDay, "UTC", new Date("2026-01-15T08:30:00Z"));
    expect(forecast.intervals.map((interval) => interval.durationHours)).toEqual([1, 3, 6, 12]);
  });
});
