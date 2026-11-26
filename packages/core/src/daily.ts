import { severity } from "./conditions.ts";
import type { Condition } from "./conditions.ts";
import type { DailyPoint, ForecastInterval } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAYTIME_FIRST_HOUR = 6;
const DAYTIME_LAST_HOUR = 17;
export const MAX_DAILY_DAYS = 10;
export const DAILY_PRECIPITATION_THRESHOLD_MM = 0.5;
const LAST_DRY_SEVERITY = severity("smoke");

interface LocalTime {
  date: string;
  hour: number;
}

interface DayAccumulator {
  hasStart: boolean;
  daytimeConditions: Map<Condition, number>;
  allConditions: Map<Condition, number>;
  temperatures: number[];
  precipitations: number[];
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

function dayFor(days: Map<string, DayAccumulator>, date: string): DayAccumulator {
  let day = days.get(date);
  if (!day) {
    day = {
      hasStart: false,
      daytimeConditions: new Map(),
      allConditions: new Map(),
      temperatures: [],
      precipitations: [],
    };
    days.set(date, day);
  }
  return day;
}

function increment(counts: Map<Condition, number>, condition: Condition): void {
  counts.set(condition, (counts.get(condition) ?? 0) + 1);
}

function isPrecipitation(condition: Condition): boolean {
  return severity(condition) > LAST_DRY_SEVERITY;
}

function mostCommon(counts: Map<Condition, number>): Condition {
  let best: Condition | undefined;
  let bestCount = 0;
  for (const [condition, count] of counts) {
    if (best === undefined || count > bestCount || (count === bestCount && severity(condition) > severity(best))) {
      best = condition;
      bestCount = count;
    }
  }
  return best!;
}

function roundPrecipitation(mm: number): number {
  return Math.round(mm * 10) / 10;
}

function toDailyPoint(date: string, day: DayAccumulator): DailyPoint {
  const conditionCounts = day.daytimeConditions.size > 0 ? day.daytimeConditions : day.allConditions;
  const point: DailyPoint = { date, condition: mostCommon(conditionCounts) };

  if (day.temperatures.length > 0) {
    point.temperatureMin = Math.min(...day.temperatures);
    point.temperatureMax = Math.max(...day.temperatures);
  }

  if (day.precipitations.length > 0) {
    point.precipitation = roundPrecipitation(day.precipitations.reduce((sum, mm) => sum + mm, 0));
    if (point.precipitation >= DAILY_PRECIPITATION_THRESHOLD_MM) {
      const precipitationCounts = new Map([...day.allConditions].filter(([condition]) => isPrecipitation(condition)));
      if (precipitationCounts.size > 0) point.condition = mostCommon(precipitationCounts);
    }
  }

  return point;
}

export function dailyFromHourly(
  intervals: ForecastInterval[],
  timeZone: string,
  fromDate?: string,
): DailyPoint[] {
  const formatter = formatterFor(timeZone);
  const days = new Map<string, DayAccumulator>();
  for (const interval of intervals) {
    const startMs = Date.parse(interval.time);
    const startLocal = localTime(new Date(startMs), formatter);
    const startDay = dayFor(days, startLocal.date);
    startDay.hasStart = true;
    if (interval.temperature !== undefined) startDay.temperatures.push(interval.temperature);
    if (interval.precipitation !== undefined) startDay.precipitations.push(interval.precipitation);

    for (let offset = 0; offset < interval.durationHours; offset++) {
      const { date, hour } =
        offset === 0 ? startLocal : localTime(new Date(startMs + offset * HOUR_MS), formatter);
      const day = date === startLocal.date ? startDay : dayFor(days, date);
      increment(day.allConditions, interval.condition);
      if (hour >= DAYTIME_FIRST_HOUR && hour <= DAYTIME_LAST_HOUR) {
        increment(day.daytimeConditions, interval.condition);
      }
    }
  }

  return [...days]
    .filter(([date, day]) => day.hasStart && (fromDate === undefined || date >= fromDate))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_DAILY_DAYS)
    .map(([date, day]) => toDailyPoint(date, day));
}
