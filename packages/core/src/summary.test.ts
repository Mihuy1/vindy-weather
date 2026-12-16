import { describe, expect, it } from "vitest";
import type { Condition } from "./conditions.ts";
import { describeForecast } from "./summary.ts";
import type { HourlyPoint } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;
const HELSINKI = "Europe/Helsinki";

function hours(start: string, count: number, at: (i: number) => Partial<HourlyPoint> = () => ({})): HourlyPoint[] {
  const startMs = Date.parse(start);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(startMs + i * HOUR_MS).toISOString(),
    condition: "overcast",
    ...at(i),
  }));
}

function helsinki(conditionAt: (i: number) => Condition, extra: (i: number) => Partial<HourlyPoint> = () => ({})) {
  return hours("2026-01-13T22:00:00Z", 48, (i) => ({ condition: conditionAt(i), ...extra(i) }));
}

function at(time: string): Date {
  const nextDay = time.startsWith("+1 ");
  const [hour, minute] = time.replace("+1 ", "").split(":").map(Number);
  return new Date(Date.UTC(2026, 0, 13 + (nextDay ? 1 : 0), 22 + hour!, minute));
}

function between(from: number, to: number, wet: Condition, dry: Condition = "overcast") {
  return (i: number): Condition => (i >= from && i < to ? wet : dry);
}

describe("describeForecast", () => {
  it("reports snow falling now until a clock time, with tonight's low", () => {
    const forecast = helsinki(between(0, 23, "snow"), (i) => ({ temperature: -i / 4 }));
    expect(describeForecast(forecast, at("19:20"), HELSINKI)).toEqual({
      span: "next-24-hours",
      clauses: [{ kind: "precipitation", condition: "snow", chance: "plain", end: { kind: "clock", time: "2026-01-14T21:00:00.000Z" } }],
      temperature: { kind: "low", celsius: -29 / 4 },
    });
  });

  it("ignores a dry-icon hour whatever its precipitation chance", () => {
    const forecast = helsinki(() => "mostly-cloudy", (i) => ({ precipitationChance: i === 20 ? 90 : 0 }));
    expect(describeForecast(forecast, at("08:00"), HELSINKI)?.clauses).toEqual([{ kind: "steady-sky", sky: "cloudy" }]);
  });

  it.each([
    [29, "slight-chance"],
    [30, "chance"],
    [60, "plain"],
    [undefined, "plain"],
  ] as const)("words a highest chance of %s%% as %s", (highest, chance) => {
    const forecast = helsinki(between(12, 15, "rain"), (i) => ({
      precipitationChance: highest === undefined ? undefined : i === 13 ? highest : 10,
    }));
    expect(describeForecast(forecast, at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({ chance });
  });

  it("gives a clock time up to 6 hours ahead and a day part after that", () => {
    const sixHours = describeForecast(helsinki(between(14, 16, "rain")), at("08:00"), HELSINKI);
    const sevenHours = describeForecast(helsinki(between(15, 17, "rain")), at("08:00"), HELSINKI);
    expect(sixHours?.clauses[0]).toMatchObject({ start: { kind: "clock", time: "2026-01-14T12:00:00.000Z" } });
    expect(sevenHours?.clauses[0]).toMatchObject({
      start: { kind: "day-part", part: "afternoon", tomorrow: false },
      end: { kind: "day-part", part: "afternoon", tomorrow: false },
    });
  });

  it("calls the hours after midnight overnight and the next morning tomorrow", () => {
    const overnight = describeForecast(helsinki(between(26, 28, "light-snow")), at("18:00"), HELSINKI);
    const tomorrow = describeForecast(helsinki(between(32, 36, "light-snow")), at("18:00"), HELSINKI);
    expect(overnight?.clauses[0]).toMatchObject({ start: { kind: "day-part", part: "overnight", tomorrow: false } });
    expect(tomorrow?.clauses[0]).toMatchObject({
      start: { kind: "day-part", part: "morning", tomorrow: true },
      end: { kind: "day-part", part: "morning", tomorrow: true },
    });
  });

  it("rounds a change to the nearest hour of the place's clock when the forecast's hours aren't on it", () => {
    const rainAt = (i: number) => ({ condition: (i >= 3 && i < 5 ? "rain" : "overcast") as Condition });
    const offHour = hours("2026-01-14T06:40:00Z", 24, rainAt);
    const kolkata = hours("2026-01-14T00:30:00Z", 24, rainAt);
    expect(describeForecast(offHour, new Date("2026-01-14T06:50:00Z"), HELSINKI)?.clauses[0]).toMatchObject({
      start: { kind: "clock", time: "2026-01-14T10:00:00.000Z" },
      end: { kind: "clock", time: "2026-01-14T12:00:00.000Z" },
    });
    expect(describeForecast(kolkata, new Date("2026-01-14T00:50:00Z"), "Asia/Kolkata")?.clauses[0]).toMatchObject({
      start: { kind: "clock", time: "2026-01-14T03:30:00.000Z" },
      end: { kind: "clock", time: "2026-01-14T05:30:00.000Z" },
    });
  });

  it("counts the hour under way when the forecast's hours aren't on the hour", () => {
    const forecast = hours("2026-01-14T06:40:00Z", 24, (i) => ({ condition: i === 0 ? "rain" : "overcast" }));
    expect(describeForecast(forecast, new Date("2026-01-14T07:30:00Z"), HELSINKI)?.clauses).toEqual([
      { kind: "precipitation", condition: "rain", chance: "plain", end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" } },
    ]);
  });

  it("names a stretch after its most common condition, giving a tie to the more severe", () => {
    const mostly = (i: number): Condition => (i === 10 ? "light-snow" : i > 10 && i < 14 ? "snow" : "overcast");
    const tie = (i: number): Condition => (i === 10 || i === 11 ? "light-snow" : i === 12 || i === 13 ? "heavy-snow" : "overcast");
    expect(describeForecast(helsinki(mostly), at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({ condition: "snow" });
    expect(describeForecast(helsinki(tie), at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({ condition: "heavy-snow" });
  });

  it("keeps one stretch per precipitation type and at most two clauses", () => {
    const forecast = helsinki((i) => (i < 10 ? "rain" : i < 12 ? "snow" : i < 14 ? "overcast" : i < 16 ? "rain" : "overcast"));
    const clauses = describeForecast(forecast, at("08:00"), HELSINKI)?.clauses;
    expect(clauses).toEqual([
      { kind: "precipitation", condition: "rain", chance: "plain", end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" } },
      {
        kind: "precipitation",
        condition: "snow",
        chance: "plain",
        start: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
        end: { kind: "clock", time: "2026-01-14T10:00:00.000Z" },
      },
    ]);
  });

  it("leaves out the end of precipitation that lasts past the forecast", () => {
    const forecast = helsinki((i) => (i >= 20 ? "rain" : "overcast"));
    expect(describeForecast(forecast, at("08:00"), HELSINKI)?.clauses[0]).toEqual({
      kind: "precipitation",
      condition: "rain",
      chance: "plain",
      start: { kind: "day-part", part: "evening", tomorrow: false },
    });
  });

  it("gives today's high until 18:00 and tonight's low from 18:00", () => {
    const forecast = helsinki(() => "overcast", (i) => ({ temperature: i === 17 ? 5 : i === 18 ? -9 : i === 30 || i === 31 ? -12 : 0 }));
    const withoutSix = forecast.filter((_, i) => i !== 30);
    expect(describeForecast(forecast, at("17:59"), HELSINKI)?.temperature).toEqual({ kind: "high", celsius: 5 });
    expect(describeForecast(forecast, at("18:00"), HELSINKI)?.temperature).toEqual({ kind: "low", celsius: -9 });
    expect(describeForecast(withoutSix, at("18:00"), HELSINKI)?.temperature).toEqual({ kind: "low", celsius: -9 });
    expect(describeForecast(forecast, at("05:00"), HELSINKI)?.temperature).toEqual({ kind: "low", celsius: 0 });
  });

  it("describes the remaining hours from 6 hours left and nothing under 6", () => {
    const forecast = helsinki(() => "clear");
    expect(describeForecast(forecast, at("+1 18:00"), HELSINKI)).toEqual({
      span: "remaining",
      clauses: [{ kind: "steady-sky", sky: "clear" }],
    });
    expect(describeForecast(forecast, at("+1 19:00"), HELSINKI)).toBeUndefined();
  });
});
