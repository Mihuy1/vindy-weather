import { severity } from "./conditions.ts";
import type { Condition } from "./conditions.ts";
import type { DailyPoint, HourlyPoint } from "./types.ts";

const DAYTIME_FIRST_HOUR = 6;
const DAYTIME_LAST_HOUR = 17;

interface LocalTime {
  date: string;
  hour: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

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

export function localDate(time: Date, timeZone: string): string {
  return localTime(time, formatterFor(timeZone)).date;
}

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
