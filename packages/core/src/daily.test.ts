import { describe, expect, it } from "vitest";
import type { Condition } from "./conditions.ts";
import { dailyFromHourly } from "./daily.ts";
import type { HourlyPoint } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

function hours(start: string, count: number, at: (i: number) => Partial<HourlyPoint> = () => ({})): HourlyPoint[] {
  const startMs = Date.parse(start);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(startMs + i * HOUR_MS).toISOString(),
    condition: "clear",
    ...at(i),
  }));
}

function helsinkiWinterDay(conditionAt: (localHour: number) => Condition): HourlyPoint[] {
  return hours("2026-01-14T22:00:00Z", 24, (i) => ({ condition: conditionAt(i) }));
}

describe("dailyFromHourly", () => {
  it("returns no days for no hours", () => {
    expect(dailyFromHourly([], "Europe/Helsinki")).toEqual([]);
  });

  it("follows a time zone far ahead of UTC", () => {
    const days = dailyFromHourly(hours("2026-11-22T10:00:00Z", 26), "Pacific/Auckland");
    expect(days.map((d) => d.date)).toEqual(["2026-11-22", "2026-11-23", "2026-11-24"]);
  });

  it("follows a time zone behind UTC", () => {
    const day = hours("2026-11-23T08:00:00Z", 24, (i) => ({ temperature: i }));
    const days = dailyFromHourly([...hours("2026-11-23T07:00:00Z", 1, () => ({ temperature: 50 })), ...day], "America/Los_Angeles");
    expect(days.map((d) => [d.date, d.temperatureMin, d.temperatureMax])).toEqual([
      ["2026-11-22", 50, 50],
      ["2026-11-23", 0, 23],
    ]);
  });

  it("gives the day the clocks go forward 23 hours", () => {
    const days = dailyFromHourly(hours("2026-03-28T22:00:00Z", 47, () => ({ precipitation: 1 })), "Europe/Helsinki");
    expect(days.map((d) => [d.date, d.precipitation])).toEqual([
      ["2026-03-29", 23],
      ["2026-03-30", 24],
    ]);
  });

  it("gives the day the clocks go back 25 hours", () => {
    const days = dailyFromHourly(hours("2026-10-24T21:00:00Z", 49, () => ({ precipitation: 1 })), "Europe/Helsinki");
    expect(days.map((d) => [d.date, d.precipitation])).toEqual([
      ["2026-10-25", 25],
      ["2026-10-26", 24],
    ]);
  });

  it("uses local daytime hours on the day the clocks change", () => {
    const day = hours("2026-03-28T22:00:00Z", 23, (i) => {
      const utcHour = (22 + i) % 24;
      return { condition: utcHour >= 3 && utcHour <= 14 ? "partly-cloudy" : "snow" };
    });
    expect(dailyFromHourly(day, "Europe/Helsinki")).toEqual([{ date: "2026-03-29", condition: "partly-cloudy" }]);
  });

  it("takes the most common daytime condition", () => {
    const day = helsinkiWinterDay((h) => (h >= 6 && h <= 17 ? (h < 10 ? "light-snow" : "overcast") : "heavy-snow"));
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.condition).toBe("overcast");
  });

  it("gives a tie to the more severe condition", () => {
    const rainFirst = helsinkiWinterDay((h) => (h < 12 ? "rain" : "clear"));
    const rainLast = helsinkiWinterDay((h) => (h < 12 ? "clear" : "rain"));
    expect(dailyFromHourly(rainFirst, "Europe/Helsinki")[0]!.condition).toBe("rain");
    expect(dailyFromHourly(rainLast, "Europe/Helsinki")[0]!.condition).toBe("rain");
  });

  it("ignores night hours when choosing the condition", () => {
    const day = helsinkiWinterDay((h) => (h >= 6 && h <= 17 ? "clear" : "snow"));
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.condition).toBe("clear");
  });

  it("includes 06:00 and 17:00 and excludes 05:00 and 18:00", () => {
    const day = helsinkiWinterDay((h) => {
      if (h === 5 || h === 18) return "rain";
      if (h === 6 || h === 17 || (h >= 7 && h <= 11)) return "clear";
      if (h >= 12 && h <= 16) return "rain";
      return "clear";
    });
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.condition).toBe("clear");
  });

  it("includes a partial last day with the hours that are there", () => {
    const all = hours("2026-01-14T22:00:00Z", 28, (i) => ({
      condition: i < 24 ? "clear" : i < 26 ? "light-snow" : "overcast",
      temperature: i < 24 ? -5 : -10 - i,
      precipitation: i < 24 ? 0 : 0.2,
    }));
    const days = dailyFromHourly(all, "Europe/Helsinki");
    expect(days).toHaveLength(2);
    expect(days[1]).toEqual({
      date: "2026-01-16",
      condition: "light-snow",
      temperatureMin: -37,
      temperatureMax: -34,
      precipitation: 0.8,
    });
  });

  it("uses only daytime hours when a partial day has some", () => {
    const all = hours("2026-01-14T22:00:00Z", 33, (i) => ({ condition: i >= 24 && i < 30 ? "snow" : "clear" }));
    expect(dailyFromHourly(all, "Europe/Helsinki")[1]).toEqual({ date: "2026-01-16", condition: "clear" });
  });

  it("includes a partial first day", () => {
    const all = hours("2026-01-15T20:00:00Z", 6);
    expect(dailyFromHourly(all, "Europe/Helsinki").map((d) => d.date)).toEqual(["2026-01-15", "2026-01-16"]);
  });

  it("leaves out temperature and precipitation when no hour has them", () => {
    const days = dailyFromHourly(hours("2026-01-14T22:00:00Z", 24), "Europe/Helsinki");
    expect(days).toEqual([{ date: "2026-01-15", condition: "clear" }]);
    expect(days[0]).not.toHaveProperty("temperatureMin");
    expect(days[0]).not.toHaveProperty("precipitation");
  });

  it("uses only the hours that have temperature and precipitation", () => {
    const day = hours("2026-01-14T22:00:00Z", 24, (i) =>
      i % 2 === 0 ? { temperature: i - 10, precipitation: 0.5 } : {},
    );
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]).toEqual({
      date: "2026-01-15",
      condition: "clear",
      temperatureMin: -10,
      temperatureMax: 12,
      precipitation: 6,
    });
  });

  it("keeps a day's precipitation of zero", () => {
    const day = hours("2026-01-14T22:00:00Z", 24, () => ({ precipitation: 0 }));
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.precipitation).toBe(0);
  });

  it("rounds total precipitation to 0.1 mm", () => {
    const day = hours("2026-01-14T22:00:00Z", 3, (i) => ({ precipitation: [0.1, 0.2, 0.4][i] }));
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.precipitation).toBe(0.7);
  });

  it("throws a RangeError for an invalid time zone", () => {
    expect(() => dailyFromHourly(hours("2026-01-15T00:00:00Z", 1), "Mars/Olympus_Mons")).toThrow(RangeError);
  });
});
