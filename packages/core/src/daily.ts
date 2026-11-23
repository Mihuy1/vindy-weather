import { severity } from "./conditions.ts";
import type { Condition } from "./conditions.ts";
import type { DailyPoint, HourlyPoint } from "./types.ts";

/** The daily condition is taken from hours starting 06:00 up to and including 17:00 local time (06:00–18:00). */
const DAYTIME_FIRST_HOUR = 6;
const DAYTIME_LAST_HOUR = 17;

interface LocalTime {
  date: string; // YYYY-MM-DD
  hour: number; // 0–23
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Throws a RangeError for an invalid IANA time zone. */
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function localTime(time: Date, formatter: Intl.DateTimeFormat): LocalTime {
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(time)) parts[part.type] = part.value;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/**
 * The local date (YYYY-MM-DD) of `time` in the IANA time zone, computed the same way as the days of `dailyFromHourly`.
 * Throws a RangeError for an invalid time zone.
 */
export function localDate(time: Date, timeZone: string): string {
  return localTime(time, formatterFor(timeZone)).date;
}

/** The most common condition; ties go to the more severe condition. */
function mostCommon(conditions: Condition[]): Condition {
  const counts = new Map<Condition, number>();
  for (const c of conditions) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best = conditions[0]!;
  let bestCount = 0;
  for (const [c, count] of counts) {
    if (count > bestCount || (count === bestCount && severity(c) > severity(best))) {
      best = c;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Removes float noise from summing hourly amounts (0.1 + 0.2 = 0.30000000000000004).
 * Sources publish precipitation to 0.1 mm, so the total is rounded to 0.1 mm.
 */
function roundPrecipitation(mm: number): number {
  return Math.round(mm * 10) / 10;
}

function toDailyPoint(date: string, hours: { point: HourlyPoint; hour: number }[]): DailyPoint {
  const daytime = hours.filter((h) => h.hour >= DAYTIME_FIRST_HOUR && h.hour <= DAYTIME_LAST_HOUR);
  const conditionHours = daytime.length > 0 ? daytime : hours;
  const day: DailyPoint = { date, condition: mostCommon(conditionHours.map((h) => h.point.condition)) };

  const temperatures = hours.flatMap((h) => (h.point.temperature === undefined ? [] : [h.point.temperature]));
  if (temperatures.length > 0) {
    day.temperatureMin = Math.min(...temperatures);
    day.temperatureMax = Math.max(...temperatures);
  }

  const amounts = hours.flatMap((h) => (h.point.precipitation === undefined ? [] : [h.point.precipitation]));
  if (amounts.length > 0) day.precipitation = roundPrecipitation(amounts.reduce((sum, mm) => sum + mm, 0));

  return day;
}

/**
 * Turns hourly values into daily values, with days in the place's IANA time zone.
 * One day per local date that has at least one hour, so a partial first or last day contains what's there.
 * A partial day (the first, if the source lacks past hours, or the last) with no daytime hours takes its condition
 * from all of its hours.
 * Only calculations on the source's own numbers: a value is absent when no hour of the day has it.
 * Throws a RangeError for an invalid time zone.
 */
export function dailyFromHourly(hours: HourlyPoint[], timeZone: string): DailyPoint[] {
  const formatter = formatterFor(timeZone);
  const days = new Map<string, { point: HourlyPoint; hour: number }[]>();
  for (const point of hours) {
    const { date, hour } = localTime(new Date(point.time), formatter);
    let day = days.get(date);
    if (!day) {
      day = [];
      days.set(date, day);
    }
    day.push({ point, hour });
  }
  return [...days].map(([date, dayHours]) => toDailyPoint(date, dayHours));
}
