import { describe, expect, it } from "vitest";
import type { Condition } from "./conditions.ts";
import { DAILY_PRECIPITATION_THRESHOLD_MM, dailyFromHourly } from "./daily.ts";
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
  it("returns no days for no intervals", () => {
    expect(dailyFromHourly([], "Europe/Helsinki")).toEqual([]);
  });

  it("follows a time zone far ahead of UTC", () => {
    const days = dailyFromHourly(hours("2026-11-22T10:00:00Z", 26), "Pacific/Auckland");
    expect(days.map((d) => d.date)).toEqual(["2026-11-22", "2026-11-23", "2026-11-24"]);
  });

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

  it("weights 6-hour intervals accurately across a spring-forward clock change", () => {
    const intervals: ForecastInterval[] = [
      interval("2026-03-29T00:00:00Z", 6, "rain", { temperature: 2, precipitation: 1 }),
      interval("2026-03-29T06:00:00Z", 6, "clear", { temperature: 8, precipitation: 0 }),
      interval("2026-03-29T12:00:00Z", 6, "rain", { temperature: 5, precipitation: 2 }),
    ];
    expect(dailyFromHourly(intervals, "Europe/Helsinki")).toEqual([
      {
        date: "2026-03-29",
        condition: "rain",
        temperatureMin: 2,
        temperatureMax: 8,
        precipitation: 3,
      },
    ]);
  });

  it("weights 6-hour intervals accurately across a fall-back clock change", () => {
    const intervals: ForecastInterval[] = [
      interval("2026-10-25T00:00:00Z", 6, "rain", { temperature: 1 }),
      interval("2026-10-25T06:00:00Z", 6, "clear", { temperature: 6 }),
      interval("2026-10-25T12:00:00Z", 6, "overcast", { temperature: 4 }),
    ];
    expect(dailyFromHourly(intervals, "Europe/Helsinki")).toEqual([
      {
        date: "2026-10-25",
        condition: "clear",
        temperatureMin: 1,
        temperatureMax: 6,
      },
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

  it("weights 12-hour intervals by their hours inside 06:00-18:00", () => {
    const intervals: ForecastInterval[] = [
      interval("2026-01-15T00:00:00Z", 12, "clear", { temperature: -2, precipitation: 0 }),
      interval("2026-01-15T12:00:00Z", 12, "rain", { temperature: 3, precipitation: 4.5 }),
    ];
    expect(dailyFromHourly(intervals, "UTC")).toEqual([
      {
        date: "2026-01-15",
        condition: "rain",
        temperatureMin: -2,
        temperatureMax: 3,
        precipitation: 4.5,
      },
    ]);

    const morningClear: ForecastInterval[] = [
      interval("2026-01-15T02:00:00Z", 12, "clear"),
      interval("2026-01-15T14:00:00Z", 12, "snow"),
    ];
    expect(dailyFromHourly(morningClear, "UTC")[0]!.condition).toBe("clear");
  });

  it("weights a mix of 1-hour and 6-hour intervals by hours in 06:00-18:00", () => {
    const clearWins: ForecastInterval[] = [
      ...hours("2026-01-15T06:00:00Z", 5, () => ({ condition: "rain", temperature: 2, precipitation: 0.08 })),
      interval("2026-01-15T11:00:00Z", 6, "clear", { temperature: 7, precipitation: 0 }),
      interval("2026-01-15T17:00:00Z", 1, "overcast", { temperature: 4, precipitation: 0 }),
    ];
    expect(dailyFromHourly(clearWins, "UTC")).toEqual([
      {
        date: "2026-01-15",
        condition: "clear",
        temperatureMin: 2,
        temperatureMax: 7,
        precipitation: 0.4,
      },
    ]);

    const tieGoesToSevere: ForecastInterval[] = [
      ...hours("2026-01-15T06:00:00Z", 6, () => ({ condition: "clear" })),
      interval("2026-01-15T12:00:00Z", 6, "rain"),
    ];
    expect(dailyFromHourly(tieGoesToSevere, "UTC")[0]!.condition).toBe("rain");
  });

  it("assigns precipitation to the interval's start day and applies midnight-crossing daytime hours to the next day", () => {
    const intervals: ForecastInterval[] = [
      interval("2026-01-15T08:00:00Z", 12, "clear", { temperature: 5, precipitation: 1.2 }),
      interval("2026-01-15T20:00:00Z", 12, "snow", { temperature: -3, precipitation: 6.4 }),
      interval("2026-01-16T08:00:00Z", 6, "overcast", { temperature: 1, precipitation: 0.5 }),
      interval("2026-01-16T14:00:00Z", 6, "snow", { temperature: 0, precipitation: 2.1 }),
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
        precipitation: 2.6,
      },
    ]);
  });

  it("assigns an evening interval's precipitation to its local start day in non-UTC time zones without creating a trailing spillover day", () => {
    const intervals: ForecastInterval[] = [
      interval("2026-01-15T05:00:00Z", 6, "clear", { temperature: -4, precipitation: 0 }),
      interval("2026-01-15T11:00:00Z", 6, "partly-cloudy", { temperature: -1, precipitation: 0.5 }),
      interval("2026-01-15T17:00:00Z", 6, "snow", { temperature: -6, precipitation: 4.2 }),
    ];
    expect(dailyFromHourly(intervals, "Europe/Helsinki")).toEqual([
      {
        date: "2026-01-15",
        condition: "snow",
        temperatureMin: -6,
        temperatureMax: -1,
        precipitation: 4.7,
      },
    ]);
  });

  it("handles multi-hour intervals in time zones far from UTC", () => {
    const aucklandIntervals: ForecastInterval[] = [
      interval("2026-11-22T12:00:00Z", 6, "rain", { temperature: 14, precipitation: 3 }),
      interval("2026-11-22T18:00:00Z", 6, "clear", { temperature: 18, precipitation: 0 }),
      interval("2026-11-23T00:00:00Z", 6, "overcast", { temperature: 21, precipitation: 0.5 }),
      interval("2026-11-23T06:00:00Z", 6, "snow", { temperature: 15, precipitation: 2 }),
    ];
    expect(dailyFromHourly(aucklandIntervals, "Pacific/Auckland")).toEqual([
      {
        date: "2026-11-23",
        condition: "rain",
        temperatureMin: 14,
        temperatureMax: 21,
        precipitation: 5.5,
      },
    ]);

    const laIntervals: ForecastInterval[] = [
      interval("2026-11-23T12:00:00Z", 6, "rain", { temperature: 11, precipitation: 2 }),
      interval("2026-11-23T18:00:00Z", 6, "clear", { temperature: 17, precipitation: 0 }),
      interval("2026-11-24T00:00:00Z", 6, "rain", { temperature: 13, precipitation: 1 }),
    ];
    expect(dailyFromHourly(laIntervals, "America/Los_Angeles")).toEqual([
      {
        date: "2026-11-23",
        condition: "rain",
        temperatureMin: 11,
        temperatureMax: 17,
        precipitation: 3,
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

  it("uses only daytime hours when a partial day has some", () => {
    const all = hours("2026-01-14T22:00:00Z", 33, (i) => ({ condition: i >= 24 && i < 30 ? "snow" : "clear" }));
    expect(dailyFromHourly(all, "Europe/Helsinki")[1]).toEqual({ date: "2026-01-16", condition: "clear" });
  });

  it("includes a partial first day", () => {
    const all = hours("2026-01-15T20:00:00Z", 6);
    expect(dailyFromHourly(all, "Europe/Helsinki").map((d) => d.date)).toEqual(["2026-01-15", "2026-01-16"]);
  });

  it("leaves out temperature and precipitation when no interval has them", () => {
    const days = dailyFromHourly(hours("2026-01-14T22:00:00Z", 24), "Europe/Helsinki");
    expect(days).toEqual([{ date: "2026-01-15", condition: "clear" }]);
    expect(days[0]).not.toHaveProperty("temperatureMin");
    expect(days[0]).not.toHaveProperty("precipitation");
  });

  it("uses only the intervals that have temperature and precipitation", () => {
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

  describe("daily condition switch to precipitation", () => {
    function cloudyDayWith(wetHours: Record<number, Partial<ForecastInterval>>): ForecastInterval[] {
      return hours("2026-01-14T22:00:00Z", 24, (i) => ({ condition: "overcast", precipitation: 0, ...wetHours[i] }));
    }

    const eveningShowers = (mm: number) =>
      Object.fromEntries(
        [15, 16, 17, 18].map((h) => [h, { condition: "light-rain-showers" as Condition, precipitation: mm }]),
      );

    it("is 0.5 mm", () => {
      expect(DAILY_PRECIPITATION_THRESHOLD_MM).toBe(0.5);
    });

    it("switches a cloudy day with 0.6 mm of evening showers to the shower condition", () => {
      const day = cloudyDayWith({
        18: { condition: "light-rain-showers", precipitation: 0.3 },
        19: { condition: "light-rain-showers", precipitation: 0.3 },
      });
      expect(dailyFromHourly(day, "Europe/Helsinki")).toEqual([
        { date: "2026-01-15", condition: "light-rain-showers", precipitation: 0.6 },
      ]);
    });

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

    it("keeps a drizzle day under 0.5 mm as drizzle", () => {
      const day = hours("2026-01-14T22:00:00Z", 24, (i) => ({
        condition: i >= 6 && i <= 17 ? "drizzle" : "overcast",
        precipitation: i === 8 ? 0.3 : 0,
      }));
      expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.condition).toBe("drizzle");
    });

    it("gives a tie between precipitation conditions to the more severe one", () => {
      const day = cloudyDayWith({
        8: { condition: "light-snow", precipitation: 0.2 },
        9: { condition: "light-snow", precipitation: 0.2 },
        20: { condition: "light-rain", precipitation: 0.2 },
        21: { condition: "light-rain", precipitation: 0.2 },
      });
      expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.condition).toBe("light-snow");
    });

    it("picks the more common of light snow and light rain", () => {
      const day = cloudyDayWith({
        8: { condition: "light-snow", precipitation: 0.2 },
        20: { condition: "light-rain", precipitation: 0.2 },
        21: { condition: "light-rain", precipitation: 0.2 },
      });
      expect(dailyFromHourly(day, "Europe/Helsinki")[0]!.condition).toBe("light-rain");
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

    it("weights multi-hour intervals by their hours on that local date", () => {
      const intervals: ForecastInterval[] = [
        interval("2026-01-14T18:00:00Z", 12, "overcast", { precipitation: 0 }),
        interval("2026-01-15T06:00:00Z", 6, "overcast", { precipitation: 0 }),
        interval("2026-01-15T12:00:00Z", 3, "overcast", { precipitation: 0 }),
        interval("2026-01-15T15:00:00Z", 6, "light-rain", { precipitation: 0.6 }),
        interval("2026-01-15T21:00:00Z", 1, "rain", { precipitation: 0 }),
        interval("2026-01-15T22:00:00Z", 1, "rain", { precipitation: 0 }),
        interval("2026-01-15T23:00:00Z", 1, "rain", { precipitation: 0 }),
      ];
      expect(dailyFromHourly(intervals, "UTC")).toEqual([
        { date: "2026-01-14", condition: "overcast", precipitation: 0 },
        { date: "2026-01-15", condition: "light-rain", precipitation: 0.6 },
      ]);
    });

    it("applies the rule to the hours that are there on a partial first day", () => {
      const all = hours("2026-01-15T14:00:00Z", 14, (i) => ({
        condition: i < 2 ? "rain-showers" : i < 8 ? "light-rain-showers" : "overcast",
        precipitation: i < 8 ? 0.1 : 0,
      }));
      expect(dailyFromHourly(all, "Europe/Helsinki")).toEqual([
        { date: "2026-01-15", condition: "light-rain-showers", precipitation: 0.8 },
        { date: "2026-01-16", condition: "overcast", precipitation: 0 },
      ]);
    });
  });

  it("throws a RangeError for an invalid time zone", () => {
    expect(() => dailyFromHourly(hours("2026-01-15T00:00:00Z", 1), "Mars/Olympus_Mons")).toThrow(RangeError);
  });
});
