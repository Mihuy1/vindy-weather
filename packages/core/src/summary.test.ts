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
      clauses: [
        {
          kind: "precipitation",
          condition: "snow",
          chance: "plain",
          end: { kind: "clock", time: "2026-01-14T21:00:00.000Z" },
          then: { sky: "cloudy" },
        },
      ],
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

  it("gives a clock time up to 6 hours ahead and a day part after that, unless an end shares the day part of a clock time", () => {
    const sixHours = describeForecast(helsinki(between(14, 16, "rain")), at("08:00"), HELSINKI);
    const sevenHours = describeForecast(helsinki(between(15, 17, "rain")), at("08:00"), HELSINKI);
    expect(sixHours?.clauses[0]).toMatchObject({ start: { kind: "clock", time: "2026-01-14T12:00:00.000Z" } });
    expect(sevenHours?.clauses[0]).toMatchObject({
      start: { kind: "day-part", part: "afternoon", tomorrow: false },
      end: { kind: "day-part", part: "afternoon", tomorrow: false },
    });

    const until = (time: string) => ({ end: { kind: "clock", time } });
    const change = helsinki((i) => (i >= 10 && i < 13 ? "rain" : i >= 13 && i < 17 ? "snow" : "overcast"));
    const thunder = helsinki((i) => (i === 13 || i === 15 ? "thundershowers" : i >= 10 && i < 20 ? "rain" : "overcast"));
    const fog = helsinki(between(13, 15, "fog"));

    expect(describeForecast(change, at("08:00"), HELSINKI)?.clauses[0]).toMatchObject(until("2026-01-14T15:00:00.000Z"));
    expect(describeForecast(thunder, at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({
      end: { kind: "day-part", part: "evening" },
      thunder: until("2026-01-14T14:00:00.000Z"),
    });
    expect(describeForecast(fog, at("08:00"), HELSINKI)?.clauses).toContainEqual(
      expect.objectContaining({ kind: "fog", ...until("2026-01-14T13:00:00.000Z") }),
    );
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

    const halfPast = hours("2026-01-14T02:00:00Z", 24, (i) => ({ condition: i >= 4 && i < 9 ? "rain" : "overcast" }));
    expect(describeForecast(halfPast, new Date("2026-01-14T02:00:00Z"), "Asia/Kolkata")?.clauses[0]).toMatchObject({
      start: { kind: "clock", time: "2026-01-14T06:30:00.000Z" },
      end: { kind: "clock", time: "2026-01-14T11:30:00.000Z" },
    });
  });

  it("counts the hour under way when the forecast's hours aren't on the hour", () => {
    const forecast = hours("2026-01-14T06:40:00Z", 24, (i) => ({ condition: i === 0 ? "rain" : "overcast" }));
    expect(describeForecast(forecast, new Date("2026-01-14T07:30:00Z"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
        then: { sky: "cloudy" },
      },
    ]);
  });

  it("names a stretch after its most common condition across bridged gaps, giving a tie to the more severe", () => {
    const mostly = (i: number): Condition => (i === 10 ? "light-snow" : i > 10 && i < 14 ? "snow" : "overcast");
    const tie = (i: number): Condition =>
      i === 10 || i === 11 ? "light-snow" : i === 14 || i === 15 ? "heavy-snow" : "overcast";
    expect(describeForecast(helsinki(mostly), at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({ condition: "snow" });
    expect(describeForecast(helsinki(tie), at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({
      condition: "heavy-snow",
      start: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
      end: { kind: "day-part", part: "afternoon", tomorrow: false },
    });
  });

  it("leaves out the end of precipitation that lasts past the forecast", () => {
    const forecast = helsinki((i) => (i >= 20 ? "rain" : "overcast"));
    expect(describeForecast(forecast, at("08:00"), HELSINKI)?.clauses[0]).toEqual({
      kind: "precipitation",
      condition: "rain",
      chance: "plain",
      start: { kind: "day-part", part: "evening", tomorrow: false },
      before: {
        sky: "cloudy",
        during: { kind: "day-part", part: "morning", tomorrow: false },
        through: { kind: "day-part", part: "afternoon", tomorrow: false },
      },
    });
  });

  it("gives the day's high before 18:00 from 03:00 to 17:00 and the night's low before 06:00 from 17:00 to 03:00", () => {
    const temperatures = new Map([[5, 1], [6, -3], [17, 7], [18, 9], [29, -9], [30, -12], [31, -12]]);
    const forecast = helsinki(() => "overcast", (i) => ({ temperature: temperatures.get(i) ?? 4 }));
    const temperatureAt = (time: string) => describeForecast(forecast, at(time), HELSINKI)?.temperature;
    expect(temperatureAt("02:59")).toEqual({ kind: "low", celsius: 1 });
    expect(temperatureAt("03:00")).toEqual({ kind: "high", celsius: 7 });
    expect(temperatureAt("16:59")).toEqual({ kind: "high", celsius: 7 });
    expect(temperatureAt("17:00")).toEqual({ kind: "low", celsius: -9 });

    const withoutSix = forecast.filter((_, i) => i !== 30);
    expect(describeForecast(withoutSix, at("17:00"), HELSINKI)?.temperature).toEqual({ kind: "low", celsius: -9 });
  });

  it("describes the remaining hours from 6 hours left, nothing under 6, and caps rolling windows at 24 points", () => {
    const forecast = helsinki(() => "clear");
    expect(describeForecast(forecast, at("+1 18:00"), HELSINKI)).toEqual({
      span: "remaining",
      clauses: [{ kind: "steady-sky", sky: "clear" }],
    });
    expect(describeForecast(forecast, at("+1 19:00"), HELSINKI)).toBeUndefined();

    const twentyFive = hours("2026-01-14T10:00:00Z", 25, (i) => ({
      condition: i === 24 ? "rain" : "overcast",
    }));
    expect(describeForecast(twentyFive, new Date("2026-01-14T10:30:00Z"), HELSINKI)).toEqual({
      span: "next-24-hours",
      clauses: [{ kind: "steady-sky", sky: "cloudy" }],
    });
    expect(describeForecast(twentyFive.slice(0, 23), new Date("2026-01-14T10:30:00Z"), HELSINKI)?.span).toBe(
      "remaining",
    );
  });
});

describe("describeForecast sky, fog and wind", () => {
  const winterDaylight = (i: number) => ({ isDaylight: i % 24 >= 9 && i % 24 < 16 });

  it("tells up to four skies in order, each with a clock time or a day part, and says when more follow", () => {
    const soon = describeForecast(helsinki((i) => (i < 12 ? "overcast" : "clear")), at("08:00"), HELSINKI);
    const later = describeForecast(helsinki((i) => (i < 15 ? "mostly-cloudy" : "partly-cloudy")), at("08:00"), HELSINKI);
    expect(soon?.clauses).toEqual([
      {
        kind: "sky-change",
        skies: [
          { sky: "cloudy", during: { kind: "day-part", part: "morning", tomorrow: false } },
          { sky: "clear", from: { kind: "clock", time: "2026-01-14T10:00:00.000Z" } },
        ],
      },
    ]);
    expect(later?.clauses).toEqual([
      {
        kind: "sky-change",
        skies: [
          { sky: "cloudy", during: { kind: "day-part", part: "morning", tomorrow: false } },
          { sky: "partly-cloudy", from: { kind: "day-part", part: "afternoon", tomorrow: false } },
        ],
      },
    ]);

    const changing = (last: Condition) =>
      helsinki(
        (i) => (i < 11 ? "overcast" : i < 15 ? "clear" : i < 21 ? "overcast" : i < 26 ? "clear" : last),
        winterDaylight,
      );
    const four = {
      kind: "sky-change",
      skies: [
        { sky: "cloudy", during: { kind: "day-part", part: "morning", tomorrow: false } },
        {
          sky: "sunny",
          from: { kind: "clock", time: "2026-01-14T09:00:00.000Z" },
          during: { kind: "day-part", part: "afternoon", tomorrow: false },
        },
        {
          sky: "cloudy",
          from: { kind: "day-part", part: "afternoon", tomorrow: false },
          during: { kind: "day-part", part: "afternoon", tomorrow: false },
        },
        { sky: "clear", from: { kind: "day-part", part: "evening", tomorrow: false } },
      ],
    };

    expect(describeForecast(changing("clear"), at("08:00"), HELSINKI)?.clauses).toEqual([four]);
    expect(describeForecast(changing("overcast"), at("08:00"), HELSINKI)?.clauses).toEqual([{ ...four, more: true }]);
  });

  it("gives a later sky a clock time up to 6 hours ahead, and marks a day part that repeats the time of the sky before", () => {
    const thirdSkyFrom = (hour: number) =>
      helsinki((i) => (i < 13 ? "clear" : i < hour ? "overcast" : i < 21 ? "partly-cloudy" : "clear"));
    const thirdSky = (hour: number) => {
      const clause = describeForecast(thirdSkyFrom(hour), at("10:00"), HELSINKI)?.clauses[0];
      return clause?.kind === "sky-change" ? clause.skies[2] : undefined;
    };
    const overnight = helsinki((i) => (i >= 26 && i < 29 ? "overcast" : "clear"));
    const afternoon = helsinki((i) => (i < 12 ? "overcast" : i < 15 ? "clear" : i < 18 ? "fog" : "overcast"));

    expect(thirdSky(16)).toMatchObject({ from: { kind: "clock", time: "2026-01-14T14:00:00.000Z" } });
    expect(thirdSky(17)).toMatchObject({ from: { kind: "day-part", part: "afternoon" } });
    expect(describeForecast(overnight, at("19:30"), HELSINKI)?.clauses[0]).toMatchObject({
      skies: [{ sky: "clear" }, { sky: "cloudy" }, { sky: "clear", repeatsDayPart: true }],
    });
    expect(describeForecast(afternoon, at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({
      skies: [{ sky: "cloudy" }, { from: { kind: "clock" } }, { sky: "fog", repeatsDayPart: true }, { sky: "cloudy" }],
    });
  });

  it("counts a sky group lasting 3 hours but not one lasting 2 or a change within it, giving the most common when none lasts 3", () => {
    const forecast = helsinki((i) => (i < 14 ? "clear" : i < 20 ? "mostly-clear" : "clear"));
    const cloudy = helsinki((i) => (i % 6 < 3 ? "overcast" : "mostly-cloudy"));
    expect(describeForecast(forecast, at("08:00"), HELSINKI)?.clauses).toEqual([{ kind: "steady-sky", sky: "clear" }]);
    expect(describeForecast(cloudy, at("08:00"), HELSINKI)?.clauses).toEqual([{ kind: "steady-sky", sky: "cloudy" }]);
    const twoHours = helsinki((i) => (i >= 12 && i < 14 ? "clear" : "overcast"));
    const threeHours = helsinki((i) => (i >= 12 && i < 15 ? "clear" : "overcast"));
    const flickering = helsinki((i) => (i === 8 ? "fog" : i % 2 === 1 ? "clear" : "overcast"));
    expect(describeForecast(twoHours, at("08:00"), HELSINKI)?.clauses).toEqual([{ kind: "steady-sky", sky: "cloudy" }]);
    expect(describeForecast(threeHours, at("08:00"), HELSINKI)?.clauses[0]).toMatchObject({
      kind: "sky-change",
      skies: [{ sky: "cloudy" }, { sky: "clear" }, { sky: "cloudy" }],
    });
    expect(describeForecast(flickering, at("08:00"), HELSINKI)?.clauses).toEqual([
      { kind: "steady-sky", sky: "clear" },
      { kind: "fog", end: { kind: "clock", time: "2026-01-14T07:00:00.000Z" } },
    ]);
  });

  it("gives the sky after a precipitation stretch, with the day part it mostly falls in, once it lasts 3 hours", () => {
    const forecast = helsinki((i) => (i < 23 ? "snow" : i < 31 ? "overcast" : "clear"), winterDaylight);
    const twoDryHours = helsinki((i) => (i < 42 ? "snow" : "overcast"));
    expect(describeForecast(forecast, at("19:20"), HELSINKI)?.clauses[0]).toMatchObject({
      end: { kind: "clock", time: "2026-01-14T21:00:00.000Z" },
      then: { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
    });
    expect(describeForecast(twoDryHours, at("19:20"), HELSINKI)?.clauses).toEqual([
      { kind: "precipitation", condition: "snow", chance: "plain", end: { kind: "day-part", part: "afternoon", tomorrow: true } },
    ]);
  });

  it("leads with the sky before precipitation that starts later, named by its one or two day parts", () => {
    const rainAtNoon = helsinki((i) => (i >= 12 && i < 20 ? "rain" : "overcast"));
    const rainOvernight = helsinki((i) => (i >= 26 && i < 30 ? "rain" : "overcast"));
    expect(describeForecast(rainAtNoon, at("07:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        before: { sky: "cloudy", during: { kind: "day-part", part: "morning", tomorrow: false } },
        start: { kind: "clock", time: "2026-01-14T10:00:00.000Z" },
        end: { kind: "day-part", part: "evening", tomorrow: false },
      },
    ]);
    expect(describeForecast(rainOvernight, at("14:00"), HELSINKI)?.clauses[0]).toEqual({
      kind: "precipitation",
      condition: "rain",
      chance: "plain",
      before: {
        sky: "cloudy",
        during: { kind: "day-part", part: "afternoon", tomorrow: false },
        through: { kind: "day-part", part: "evening", tomorrow: false },
      },
      start: { kind: "day-part", part: "overnight", tomorrow: false },
      end: { kind: "day-part", part: "overnight", tomorrow: false },
    });
  });

  it("says sunny for a clear sky mostly in daylight and clear for one mostly in the dark, with no day part repeating the change's", () => {
    const clearDay = helsinki((i) => (i < 16 ? "clear" : "overcast"), winterDaylight);
    const clearNight = helsinki((i) => (i < 16 ? "overcast" : "mostly-clear"), winterDaylight);
    expect(describeForecast(clearDay, at("09:00"), HELSINKI)?.clauses[0]).toEqual({
      kind: "sky-change",
      skies: [{ sky: "sunny" }, { sky: "cloudy", from: { kind: "day-part", part: "afternoon", tomorrow: false } }],
    });
    expect(describeForecast(clearNight, at("09:00"), HELSINKI)?.clauses[0]).toMatchObject({
      skies: [{ sky: "cloudy" }, { sky: "clear" }],
    });
  });

  it("always mentions fog, even when precipitation fills the sentences or the fog is too short to change the sky", () => {
    const wet = helsinki((i) => (i < 10 ? "fog" : i >= 13 && i < 15 ? "rain" : i >= 17 && i < 19 ? "snow" : "overcast"));
    const short = helsinki((i) => (i >= 10 && i < 12 ? "fog" : "overcast"));
    const wetClauses = describeForecast(wet, at("08:00"), HELSINKI)?.clauses;
    expect(wetClauses?.map((c) => c.kind)).toEqual(["precipitation", "fog"]);
    expect(wetClauses?.[1]).toEqual({ kind: "fog", end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" } });
    expect(describeForecast(short, at("08:00"), HELSINKI)?.clauses).toEqual([
      { kind: "steady-sky", sky: "cloudy" },
      {
        kind: "fog",
        start: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
        end: { kind: "clock", time: "2026-01-14T10:00:00.000Z" },
      },
    ]);
  });

  it("keeps fog spells apart and gives only those the sky leaves out, as again when the sky already named fog", () => {
    const morningAndEvening = helsinki((i) => (i === 8 || i === 20 ? "fog" : "overcast"));
    expect(describeForecast(morningAndEvening, at("08:00"), HELSINKI)?.clauses).toEqual([
      { kind: "steady-sky", sky: "cloudy" },
      {
        kind: "fog",
        end: { kind: "clock", time: "2026-01-14T07:00:00.000Z" },
        again: {
          start: { kind: "day-part", part: "evening", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
        },
      },
    ]);

    const foggyBeforeRain = helsinki((i) => (i < 12 ? "fog" : i < 15 ? "rain" : i === 25 ? "fog" : "overcast"));
    const foggyLater = helsinki((i) => (i === 9 || i >= 18 ? "fog" : "overcast"));
    expect(describeForecast(foggyBeforeRain, at("08:00"), HELSINKI)?.clauses[1]).toEqual({
      kind: "fog",
      start: { kind: "day-part", part: "overnight", tomorrow: false },
      end: { kind: "day-part", part: "overnight", tomorrow: false },
      afterFoggySky: true,
    });
    expect(describeForecast(foggyLater, at("08:00"), HELSINKI)?.clauses).toEqual([
      expect.objectContaining({ kind: "sky-change", skies: [expect.anything(), expect.objectContaining({ sky: "fog" })] }),
      {
        kind: "fog",
        start: { kind: "clock", time: "2026-01-14T07:00:00.000Z" },
        end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
      },
    ]);
  });

  it("leaves out fog told as a third or fourth sky, giving the spells on either side of it separately", () => {
    const thirdSky = helsinki((i) => (i < 12 ? "overcast" : i < 16 ? "clear" : i < 20 ? "fog" : "overcast"));
    const fourthSky = helsinki((i) => (i < 11 ? "overcast" : i < 14 ? "clear" : i < 18 ? "overcast" : "fog"));
    const aroundThirdSky = helsinki((i) =>
      i < 11 || i === 15 || (i >= 19 && i < 22) || i === 26 ? "fog" : "overcast",
    );
    const kinds = (forecast: HourlyPoint[]) =>
      describeForecast(forecast, at("08:00"), HELSINKI)?.clauses.map((clause) => clause.kind);

    expect(kinds(thirdSky)).toEqual(["sky-change"]);
    expect(kinds(fourthSky)).toEqual(["sky-change"]);
    expect(describeForecast(aroundThirdSky, at("08:00"), HELSINKI)?.clauses[1]).toEqual({
      kind: "fog",
      start: { kind: "day-part", part: "afternoon", tomorrow: false },
      end: { kind: "day-part", part: "afternoon", tomorrow: false },
      again: {
        start: { kind: "day-part", part: "overnight", tomorrow: false },
        end: { kind: "day-part", part: "overnight", tomorrow: false },
      },
      afterFoggySky: true,
    });
  });

  it.each([
    [10.7, undefined],
    [10.8, "windy"],
    [17.1, "windy"],
    [17.2, "strong-winds"],
  ] as const)("words a strongest mean wind of %s m/s as %s, with the top gust", (strongest, band) => {
    const forecast = helsinki(
      () => "overcast",
      (i) => ({ windSpeed: i === 15 ? strongest : 6, windGust: i === 20 ? 24.6 : 12 }),
    );
    const wind = describeForecast(forecast, at("08:00"), HELSINKI)?.clauses.find((c) => c.kind === "wind");
    expect(wind).toEqual(band === undefined ? undefined : { kind: "wind", band, gust: 24.6 });
  });

  it("leaves out wind when the source gives none and the gust when it gives no gusts", () => {
    const noWind = helsinki(() => "overcast", () => ({ windGust: 30 }));
    const noGusts = helsinki(() => "overcast", () => ({ windSpeed: 12 }));
    expect(describeForecast(noWind, at("08:00"), HELSINKI)?.clauses).toEqual([{ kind: "steady-sky", sky: "cloudy" }]);
    expect(describeForecast(noGusts, at("08:00"), HELSINKI)?.clauses[1]).toEqual({ kind: "wind", band: "windy" });
  });

  it("says notable wind after the weather sentences even when two of them fill the cap", () => {
    const twoStretches = helsinki(
      (i) => (i >= 12 && i < 14 ? "rain" : i >= 16 && i < 18 ? "snow" : "overcast"),
      () => ({ windSpeed: 14, windGust: 20 }),
    );
    const kinds = describeForecast(twoStretches, at("08:00"), HELSINKI)?.clauses.map((c) => c.kind);
    expect(kinds).toEqual(["precipitation", "precipitation", "wind"]);
  });
});

describe("describeForecast: showery and mixed precipitation", () => {
  it("bridges a 2-hour dry gap, splits on a 3-hour gap and says again only for a spell with the same condition and chance", () => {
    const twoHourGap = helsinki((i) => (i === 8 || i === 9 || i === 12 || i === 13 ? "rain" : "overcast"));
    const threeHourGap = helsinki((i) => (i === 8 || i === 9 || i === 13 || i === 14 ? "rain" : "overcast"));
    const unlike = helsinki(
      (i) => (i === 8 || i === 9 ? "drizzle" : i >= 13 && i < 16 ? "heavy-rain" : "overcast"),
      (i) => ({ precipitationChance: i < 12 ? 10 : 90 }),
    );

    expect(describeForecast(twoHourGap, at("08:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        end: { kind: "clock", time: "2026-01-14T12:00:00.000Z" },
        then: { sky: "cloudy" },
      },
    ]);
    expect(describeForecast(threeHourGap, at("08:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
        again: {
          start: { kind: "clock", time: "2026-01-14T11:00:00.000Z" },
          end: { kind: "clock", time: "2026-01-14T13:00:00.000Z" },
        },
      },
    ]);
    expect(describeForecast(unlike, at("08:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "drizzle",
        chance: "slight-chance",
        end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
      },
      {
        kind: "precipitation",
        condition: "heavy-rain",
        chance: "plain",
        start: { kind: "clock", time: "2026-01-14T11:00:00.000Z" },
        end: { kind: "clock", time: "2026-01-14T14:00:00.000Z" },
        then: { sky: "cloudy" },
      },
    ]);
  });

  it("reports a type change with its time, each side with its own chance and on and off", () => {
    const forecast = helsinki(
      (i) => (i >= 18 && i < 21 ? "rain" : i === 21 || i === 23 || i === 25 || i === 26 ? "snow" : "overcast"),
      (i) => ({ precipitationChance: i < 21 ? 90 : 10 }),
    );
    expect(describeForecast(forecast, at("18:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation-change",
        from: { condition: "rain", chance: "plain" },
        to: { condition: "snow", chance: "slight-chance", onAndOff: true },
        at: { kind: "clock", time: "2026-01-14T19:00:00.000Z" },
        end: { kind: "day-part", part: "overnight", tomorrow: false },
      },
    ]);
  });

  it("joins thunder to the precipitation stretch it falls in", () => {
    const forecast = helsinki(
      (i) => (i >= 18 && i < 25 ? "rain" : i === 25 ? "thundershowers" : i === 26 ? "rain" : i >= 30 && i < 32 ? "snow" : "overcast"),
      (i) => ({ precipitationChance: i === 25 ? 45 : 80 }),
    );
    expect(describeForecast(forecast, at("15:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        before: { sky: "cloudy", during: { kind: "day-part", part: "afternoon", tomorrow: false } },
        start: { kind: "clock", time: "2026-01-14T16:00:00.000Z" },
        end: { kind: "day-part", part: "overnight", tomorrow: false },
        thunder: {
          chance: "chance",
          start: { kind: "day-part", part: "overnight", tomorrow: false },
          end: { kind: "day-part", part: "overnight", tomorrow: false },
        },
      },
      {
        kind: "precipitation",
        condition: "snow",
        chance: "plain",
        start: { kind: "day-part", part: "morning", tomorrow: true },
        end: { kind: "day-part", part: "morning", tomorrow: true },
        then: { sky: "cloudy" },
      },
    ]);
  });

  it("drops later precipitation at the two-sentence limit while keeping thunder and the temperature", () => {
    const noThunder = helsinki(
      (i) => (i >= 8 && i < 10 ? "rain" : i >= 13 && i < 15 ? "sleet" : i >= 19 && i < 21 ? "snow" : "overcast"),
      (i) => ({ temperature: i === 12 ? 4 : 1 }),
    );
    expect(describeForecast(noThunder, at("08:00"), HELSINKI)).toEqual({
      span: "next-24-hours",
      clauses: [
        { kind: "precipitation", condition: "rain", chance: "plain", end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" } },
        {
          kind: "precipitation",
          condition: "sleet",
          chance: "plain",
          start: { kind: "clock", time: "2026-01-14T11:00:00.000Z" },
          end: { kind: "clock", time: "2026-01-14T13:00:00.000Z" },
        },
      ],
      temperature: { kind: "high", celsius: 4 },
    });

    const withThunder = helsinki(
      (i) =>
        i >= 8 && i < 10
          ? "rain"
          : i >= 13 && i < 15
            ? "sleet"
            : i >= 19 && i < 21
              ? "thundershowers"
              : "overcast",
      (i) => ({ temperature: i === 12 ? 4 : 1, precipitationChance: i >= 19 && i < 21 ? 50 : 80 }),
    );
    expect(describeForecast(withThunder, at("08:00"), HELSINKI)).toEqual({
      span: "next-24-hours",
      clauses: [
        { kind: "precipitation", condition: "rain", chance: "plain", end: { kind: "clock", time: "2026-01-14T08:00:00.000Z" } },
        {
          kind: "precipitation",
          condition: "thundershowers",
          chance: "chance",
          start: { kind: "day-part", part: "evening", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
          then: { sky: "cloudy", during: { kind: "day-part", part: "overnight", tomorrow: false } },
        },
      ],
      temperature: { kind: "high", celsius: 4 },
    });
  });

  it("keeps fog and every thunder spell within two sentences, joining a later spell's thunder to the kept one", () => {
    const forecast = helsinki(
      (i) =>
        i === 8
          ? "fog"
          : i >= 10 && i < 13
            ? i === 11 ? "thundershowers" : "rain"
            : i >= 15 && i < 17
              ? "snow"
              : i >= 19 && i < 21
                ? "thundershowers"
                : "overcast",
    );
    expect(describeForecast(forecast, at("08:00"), HELSINKI)?.clauses).toEqual([
      {
        kind: "precipitation",
        condition: "rain",
        chance: "plain",
        start: { kind: "clock", time: "2026-01-14T08:00:00.000Z" },
        end: { kind: "clock", time: "2026-01-14T11:00:00.000Z" },
        thunder: {
          chance: "plain",
          start: { kind: "clock", time: "2026-01-14T09:00:00.000Z" },
          end: { kind: "clock", time: "2026-01-14T10:00:00.000Z" },
          again: {
            chance: "plain",
            start: { kind: "day-part", part: "evening", tomorrow: false },
            end: { kind: "day-part", part: "evening", tomorrow: false },
          },
        },
      },
      { kind: "fog", end: { kind: "clock", time: "2026-01-14T07:00:00.000Z" } },
    ]);
  });
});
