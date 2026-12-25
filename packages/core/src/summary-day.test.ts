import { describe, expect, it } from "vitest";
import type { Condition } from "./conditions.ts";
import { describeDayForecast } from "./summary.ts";
import type { ForecastInterval } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;
const HELSINKI = "Europe/Helsinki";

function intervalsFrom(
  start: string,
  count: number,
  at: (i: number) => Partial<ForecastInterval> = () => ({}),
): ForecastInterval[] {
  const startMs = Date.parse(start);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(startMs + i * HOUR_MS).toISOString(),
    durationHours: 1,
    condition: "overcast",
    ...at(i),
  }));
}

function helsinkiDay(
  date: string,
  count: number,
  offsetHours: number,
  conditionAt: (i: number) => Condition,
  extra: (i: number) => Partial<ForecastInterval> = () => ({}),
): ForecastInterval[] {
  const [year, month, day] = date.split("-").map(Number);
  const start = new Date(Date.UTC(year!, month! - 1, day!, -offsetHours)).toISOString();
  return intervalsFrom(start, count, (i) => ({ condition: conditionAt(i), ...extra(i) }));
}

describe("describeDayForecast", () => {
  it("reports a steady sky all day with both high and low temperatures, and no temperature when the source gives none", () => {
    const sunny = helsinkiDay(
      "2026-06-21",
      24,
      3,
      () => "clear",
      (i) => ({ isDaylight: i >= 4 && i < 23, temperature: i === 14 ? 22 : i === 4 ? 11 : 16 }),
    );
    const noTemp = helsinkiDay("2026-12-21", 24, 2, () => "overcast", () => ({ isDaylight: false }));

    expect(describeDayForecast(sunny, "2026-06-21", HELSINKI)).toEqual({
      span: "day",
      clauses: [{ kind: "steady-sky", sky: "sunny" }],
      temperature: { kind: "range", highCelsius: 22, lowCelsius: 11 },
    });
    expect(describeDayForecast(noTemp, "2026-12-21", HELSINKI)?.temperature).toBeUndefined();
  });

  it("gives precipitation day parts and no clock times, ending the last hour in the evening and leaving out the times of rain all day and the day part of a sky that follows in the same one", () => {
    const allDayRain = helsinkiDay("2026-11-25", 24, 2, () => "rain");
    const eveningRain = helsinkiDay("2026-11-25", 24, 2, (i) => (i >= 18 ? "rain" : "overcast"));
    const rainIntoEvening = helsinkiDay("2026-11-25", 24, 2, (i) => (i < 20 ? "rain" : "overcast"));
    const twoSpells = helsinkiDay("2026-11-25", 24, 2, (i) =>
      (i >= 6 && i < 9) || i >= 18 ? "rain" : "overcast",
    );

    expect(describeDayForecast(allDayRain, "2026-11-25", HELSINKI)?.clauses).toEqual([
      { kind: "precipitation", condition: "rain", chance: "plain" },
    ]);
    expect(describeDayForecast(eveningRain, "2026-11-25", HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        before: { sky: "cloudy" },
        start: { kind: "day-part", part: "evening", tomorrow: false },
        end: { kind: "day-part", part: "evening", tomorrow: false },
      },
    ]);
    expect(describeDayForecast(rainIntoEvening, "2026-11-25", HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        start: { kind: "day-part", part: "overnight", tomorrow: false },
        end: { kind: "day-part", part: "evening", tomorrow: false },
        then: { sky: "cloudy" },
      },
    ]);
    expect(describeDayForecast(twoSpells, "2026-11-25", HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        before: { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
        start: { kind: "day-part", part: "morning", tomorrow: false },
        end: { kind: "day-part", part: "morning", tomorrow: false },
        again: {
          start: { kind: "day-part", part: "evening", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
        },
      },
    ]);
  });

  it("reports precipitation type changes and sky changes with day parts only and never tomorrow", () => {
    const rainToSnow = helsinkiDay("2026-11-25", 24, 2, (i) => (i < 12 ? "rain" : "snow"));
    const skyShift = helsinkiDay(
      "2026-11-25",
      24,
      2,
      (i) => (i < 6 ? "overcast" : "clear"),
      (i) => ({ isDaylight: i >= 9 && i < 16 }),
    );

    const fourSkies = helsinkiDay(
      "2026-11-25",
      24,
      2,
      (i) => (i < 10 || (i >= 14 && i < 19) ? "overcast" : "clear"),
      (i) => ({ isDaylight: i >= 9 && i < 16 }),
    );

    expect(describeDayForecast(rainToSnow, "2026-11-25", HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation-change",
        from: { condition: "rain", chance: "plain" },
        to: { condition: "snow", chance: "plain" },
        at: { kind: "day-part", part: "afternoon", tomorrow: false },
      },
    ]);
    expect(describeDayForecast(skyShift, "2026-11-25", HELSINKI)?.clauses).toEqual([
      {
        kind: "sky-change",
        skies: [
          { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
          { sky: "clear", from: { kind: "day-part", part: "morning", tomorrow: false } },
        ],
      },
    ]);
    expect(describeDayForecast(fourSkies, "2026-11-25", HELSINKI)?.clauses).toEqual([
      {
        kind: "sky-change",
        skies: [
          { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
          {
            sky: "sunny",
            from: { kind: "day-part", part: "morning", tomorrow: false },
            during: { kind: "day-part", part: "morning", tomorrow: false },
          },
          {
            sky: "cloudy",
            from: { kind: "day-part", part: "afternoon", tomorrow: false },
            during: { kind: "day-part", part: "afternoon", tomorrow: false },
          },
          { sky: "clear", from: { kind: "day-part", part: "evening", tomorrow: false } },
        ],
      },
    ]);
  });

  it("gives fog that starts the day and comes back at its end with day parts for both spells", () => {
    const foggy = helsinkiDay("2026-11-25", 24, 2, (i) => (i < 2 || i >= 22 ? "fog" : "overcast"));

    expect(describeDayForecast(foggy, "2026-11-25", HELSINKI)?.clauses).toEqual([
      { kind: "steady-sky", sky: "cloudy" },
      {
        kind: "fog",
        start: { kind: "day-part", part: "overnight", tomorrow: false },
        end: { kind: "day-part", part: "overnight", tomorrow: false },
        again: {
          start: { kind: "day-part", part: "evening", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
        },
      },
    ]);
  });

  it("summarizes 3-hour and 6-hour forecast intervals across day parts with thunder, fog and wind", () => {
    const threeHourDay: ForecastInterval[] = Array.from({ length: 8 }, (_, i) => ({
      time: new Date(Date.UTC(2026, 10, 25, i * 3 - 2)).toISOString(),
      durationHours: 3,
      condition: i === 2 ? "rain" : i === 3 ? "thundershowers" : i === 7 ? "fog" : "overcast",
      temperature: i === 4 ? 14 : i === 0 ? 5 : 9,
      windSpeed: i === 5 ? 12 : 4,
      windGust: i === 5 ? 18 : 6,
    }));

    expect(describeDayForecast(threeHourDay, "2026-11-25", HELSINKI)).toEqual({
      span: "day",
      clauses: [
        {
          kind: "precipitation",
          condition: "thundershowers",
          chance: "plain",
          before: { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
          start: { kind: "day-part", part: "morning", tomorrow: false },
          end: { kind: "day-part", part: "morning", tomorrow: false },
        },
        {
          kind: "fog",
          start: { kind: "day-part", part: "evening", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
        },
        { kind: "wind", band: "windy", gust: 18 },
      ],
      temperature: { kind: "range", highCelsius: 14, lowCelsius: 5 },
    });

    const sixHourDay: ForecastInterval[] = [
      { time: "2026-11-24T19:00:00Z", durationHours: 6, condition: "overcast", temperature: -20 },
      { time: "2026-11-25T01:00:00Z", durationHours: 6, condition: "overcast", temperature: 2 },
      { time: "2026-11-25T07:00:00Z", durationHours: 6, condition: "rain", temperature: 8 },
      { time: "2026-11-25T13:00:00Z", durationHours: 6, condition: "clear", isDaylight: false, temperature: 4 },
      { time: "2026-11-25T19:00:00Z", durationHours: 6, condition: "clear", isDaylight: false, temperature: 1 },
    ];

    expect(describeDayForecast(sixHourDay, "2026-11-25", HELSINKI)).toEqual({
      span: "day",
      clauses: [
        {
          kind: "precipitation",
          condition: "rain",
          chance: "plain",
          before: { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
          start: { kind: "day-part", part: "morning", tomorrow: false },
          end: { kind: "day-part", part: "afternoon", tomorrow: false },
          then: { sky: "clear", during: { kind: "day-part", part: "evening", tomorrow: false } },
        },
      ],
      temperature: { kind: "range", highCelsius: 8, lowCelsius: 1 },
    });
  });

  it("ignores 12-hour intervals and returns undefined for a 12-hour-only day", () => {
    const twelveHourOnly: ForecastInterval[] = [
      { time: "2026-11-24T22:00:00Z", durationHours: 12, condition: "rain", temperature: 5 },
      { time: "2026-11-25T10:00:00Z", durationHours: 12, condition: "clear", temperature: 9 },
    ];
    expect(describeDayForecast(twelveHourOnly, "2026-11-25", HELSINKI)).toBeUndefined();

    const multiDay = intervalsFrom("2026-11-24T12:00:00Z", 48, (i) => ({
      condition: i < 10 || i >= 34 ? "snow" : "clear",
      temperature: i < 10 || i >= 34 ? -20 : 5,
    }));
    const withTwelveHour: ForecastInterval[] = [
      ...multiDay,
      { time: "2026-11-25T10:00:00Z", durationHours: 12, condition: "heavy-rain", temperature: 30 },
    ];

    expect(describeDayForecast(withTwelveHour, "2026-11-25", HELSINKI)).toEqual({
      span: "day",
      clauses: [{ kind: "steady-sky", sky: "clear" }],
      temperature: { kind: "range", highCelsius: 5, lowCelsius: 5 },
    });
  });

  it("requires at least 6 covered hours of 1h, 3h or 6h intervals inside the target day", () => {
    const fiveOneHour = helsinkiDay("2026-11-25", 5, 2, () => "clear");
    const sixOneHour = helsinkiDay("2026-11-25", 6, 2, () => "clear");
    const fiveMixed: ForecastInterval[] = [
      ...helsinkiDay("2026-11-25", 2, 2, () => "clear"),
      { time: "2026-11-25T00:00:00Z", durationHours: 3, condition: "clear" },
    ];
    const lateSixHourCrossingMidnight: ForecastInterval[] = [
      { time: "2026-11-25T19:00:00Z", durationHours: 6, condition: "clear" },
    ];
    const twoThreeHour: ForecastInterval[] = [
      { time: "2026-11-25T16:00:00Z", durationHours: 3, condition: "clear" },
      { time: "2026-11-25T19:00:00Z", durationHours: 3, condition: "clear" },
    ];

    expect(describeDayForecast(fiveOneHour, "2026-11-25", HELSINKI)).toBeUndefined();
    expect(describeDayForecast(fiveMixed, "2026-11-25", HELSINKI)).toBeUndefined();
    expect(describeDayForecast(lateSixHourCrossingMidnight, "2026-11-25", HELSINKI)).toBeUndefined();
    expect(describeDayForecast(sixOneHour, "2026-11-25", HELSINKI)).toEqual({
      span: "day",
      clauses: [{ kind: "steady-sky", sky: "clear" }],
    });
    expect(describeDayForecast(twoThreeHour, "2026-11-25", HELSINKI)).toEqual({
      span: "day",
      clauses: [{ kind: "steady-sky", sky: "clear" }],
    });
  });

  it("handles a 23-hour spring-forward DST day without splitting rain across the skipped hour", () => {
    const springDay = intervalsFrom("2026-03-28T22:00:00Z", 23, (i) => ({
      condition: i === 1 || i === 4 ? "rain" : "overcast",
      temperature: i === 22 ? 9 : i === 3 ? -1 : 3,
    }));

    expect(describeDayForecast(springDay, "2026-03-29", HELSINKI)).toEqual({
      span: "day",
      clauses: [
        {
          kind: "precipitation",
          condition: "rain",
          chance: "plain",
          start: { kind: "day-part", part: "overnight", tomorrow: false },
          end: { kind: "day-part", part: "overnight", tomorrow: false },
          then: { sky: "cloudy" },
        },
      ],
      temperature: { kind: "range", highCelsius: 9, lowCelsius: -1 },
    });
  });

  it("handles a 25-hour fall-back DST day including both repeated local hours", () => {
    const fallDay = intervalsFrom("2026-10-24T21:00:00Z", 25, (i) => ({
      condition: i === 24 ? "snow" : "overcast",
      temperature: i === 3 ? -4 : i === 4 ? -9 : i === 15 ? 6 : 1,
    }));

    expect(describeDayForecast(fallDay, "2026-10-25", HELSINKI)).toEqual({
      span: "day",
      clauses: [
        {
          kind: "precipitation",
          condition: "snow",
          chance: "plain",
          before: { sky: "cloudy" },
          start: { kind: "day-part", part: "evening", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
        },
      ],
      temperature: { kind: "range", highCelsius: 6, lowCelsius: -9 },
    });
  });
});
