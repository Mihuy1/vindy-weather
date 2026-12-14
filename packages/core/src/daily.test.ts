import { describe, expect, it } from "vitest";
import type { Condition } from "./conditions.ts";
import { dailyFromHourly } from "./daily.ts";
import type { ForecastInterval, IntervalDurationHours } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

function hours(
  start: string,
  count: number,
  at: (i: number) => Partial<ForecastInterval> = () => ({}),
): ForecastInterval[] {
  const startMs = Date.parse(start);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(startMs + i * HOUR_MS).toISOString(),
    durationHours: 1,
    condition: "clear",
    ...at(i),
  }));
}

function interval(
  time: string,
  durationHours: IntervalDurationHours,
  condition: Condition,
  extra: Partial<ForecastInterval> = {},
): ForecastInterval {
  return {
    time,
    durationHours,
    condition,
    ...extra,
  };
}

function helsinkiWinterDay(conditionAt: (localHour: number) => Condition): ForecastInterval[] {
  return hours("2026-01-14T22:00:00Z", 24, (i) => ({ condition: conditionAt(i) }));
}

describe("dailyFromHourly", () => {

  it("follows a time zone behind UTC", () => {
    const day = hours("2026-11-23T08:00:00Z", 24, (i) => ({ temperature: i }));
    const days = dailyFromHourly(
      [...hours("2026-11-23T07:00:00Z", 1, () => ({ temperature: 50 })), ...day],
      "America/Los_Angeles",
    );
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

  it("weights 6-hour intervals by their hours inside 06:00-18:00", () => {
    const clearWins: ForecastInterval[] = [
      interval("2026-01-15T04:00:00Z", 6, "rain", { temperature: 1 }),
      interval("2026-01-15T10:00:00Z", 6, "clear", { temperature: 5 }),
      interval("2026-01-15T16:00:00Z", 6, "overcast", { temperature: 3 }),
    ];
    expect(dailyFromHourly(clearWins, "UTC")[0]).toEqual({
      date: "2026-01-15",
      condition: "clear",
      temperatureMin: 1,
      temperatureMax: 5,
    });

    const tieToSevere: ForecastInterval[] = [
      interval("2026-01-15T04:00:00Z", 6, "rain"),
      interval("2026-01-15T10:00:00Z", 6, "clear"),
      interval("2026-01-15T16:00:00Z", 6, "rain"),
    ];
    expect(dailyFromHourly(tieToSevere, "UTC")[0]!.condition).toBe("rain");
  });

  it("assigns precipitation to the interval's start day and applies midnight-crossing daytime hours to the next day", () => {
    const intervals: ForecastInterval[] = [
      interval("2026-01-15T08:00:00Z", 12, "clear", { temperature: 5, precipitation: 1.2 }),
      interval("2026-01-15T20:00:00Z", 12, "snow", { temperature: -3, precipitation: 6.4 }),
      interval("2026-01-16T08:00:00Z", 6, "overcast", { temperature: 1, precipitation: 0.1 }),
      interval("2026-01-16T14:00:00Z", 6, "snow", { temperature: 0, precipitation: 0.2 }),
    ];
    expect(dailyFromHourly(intervals, "UTC")).toEqual([
      {
        date: "2026-01-15",
        condition: "snow",
        temperatureMin: -3,
        temperatureMax: 5,
        precipitation: 7.6,
      },
      {
        date: "2026-01-16",
        condition: "snow",
        temperatureMin: 0,
        temperatureMax: 1,
        precipitation: 0.3,
      },
    ]);
  });

  it("caps the daily forecast at 10 days", () => {
    const twelveDays: ForecastInterval[] = Array.from({ length: 12 * 4 }, (_, i) =>
      interval(new Date(Date.parse("2026-01-15T00:00:00Z") + i * 6 * HOUR_MS).toISOString(), 6, "clear", {
        temperature: i,
      }),
    );
    const days = dailyFromHourly(twelveDays, "UTC");
    expect(days).toHaveLength(10);
    expect(days[0]!.date).toBe("2026-01-15");
    expect(days[9]!.date).toBe("2026-01-24");

    const fromSecondDay = dailyFromHourly(twelveDays, "UTC", "2026-01-16");
    expect(fromSecondDay).toHaveLength(10);
    expect(fromSecondDay[0]!.date).toBe("2026-01-16");
    expect(fromSecondDay[9]!.date).toBe("2026-01-25");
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

  it("leaves out temperature and precipitation when no interval has them", () => {
    const days = dailyFromHourly(hours("2026-01-14T22:00:00Z", 24), "Europe/Helsinki");
    expect(days).toEqual([{ date: "2026-01-15", condition: "clear" }]);
    expect(days[0]).not.toHaveProperty("temperatureMin");
    expect(days[0]).not.toHaveProperty("precipitation");
  });

  it("rounds total precipitation to 0.1 mm", () => {
    const day = hours("2026-01-14T22:00:00Z", 3, (i) => ({ precipitation: [0.1, 0.2, 0.4][i] }));
    expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.precipitation).toBe(0.7);
  });

  describe("daily condition switch to precipitation", () => {
    function cloudyDayWith(wetHours: Record<number, Partial<ForecastInterval>>): ForecastInterval[] {
      return hours("2026-01-14T22:00:00Z", 24, (i) => ({ condition: "overcast", precipitation: 0, ...wetHours[i] }));
    }

    const eveningShowers = (mm: number) =>
      Object.fromEntries(
        [15, 16, 17, 18].map((h) => [h, { condition: "light-rain-showers" as Condition, precipitation: mm }]),
      );

    it("keeps the usual condition at 0.4 mm", () => {
      expect(dailyFromHourly(cloudyDayWith(eveningShowers(0.1)), "Europe/Helsinki")).toEqual([
        { date: "2026-01-15", condition: "overcast", precipitation: 0.4 },
      ]);
    });

    it("switches at exactly 0.5 mm and at a total that rounds up to 0.5 mm", () => {
      const exactly = cloudyDayWith({
        ...eveningShowers(0.1),
        19: { condition: "light-rain-showers", precipitation: 0.1 },
      });
      expect(dailyFromHourly(exactly, "Europe/Helsinki")[0]).toEqual({
        date: "2026-01-15",
        condition: "light-rain-showers",
        precipitation: 0.5,
      });

      const roundsUp = cloudyDayWith(eveningShowers(0.12));
      expect(dailyFromHourly(roundsUp, "Europe/Helsinki")[0]).toEqual({
        date: "2026-01-15",
        condition: "light-rain-showers",
        precipitation: 0.5,
      });
    });

    it("keeps the usual condition and the amount when the only precipitation comes from a dry-condition interval", () => {
      const intervals: ForecastInterval[] = [
        interval("2026-01-15T00:00:00Z", 6, "clear", { precipitation: 0 }),
        interval("2026-01-15T06:00:00Z", 6, "partly-cloudy", { precipitation: 0 }),
        interval("2026-01-15T12:00:00Z", 6, "partly-cloudy", { precipitation: 1.2 }),
        interval("2026-01-15T18:00:00Z", 6, "overcast", { precipitation: 0 }),
      ];
      expect(dailyFromHourly(intervals, "UTC")).toEqual([
        { date: "2026-01-15", condition: "partly-cloudy", precipitation: 1.2 },
      ]);
    });

  });

});
