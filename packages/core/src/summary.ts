import { isPrecipitationCondition, severity } from "./conditions.ts";
import type { Condition } from "./conditions.ts";
import type { HourlyPoint } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

export const SUMMARY_HOURS = 24;
export const SUMMARY_MIN_HOURS = 6;
export const SUMMARY_CLOCK_TIME_HOURS = 6;
export const SUMMARY_SLIGHT_CHANCE_BELOW = 30;
export const SUMMARY_CHANCE_BELOW = 60;
export const SUMMARY_MAX_CLAUSES = 2;
export const SUMMARY_MORNING_FROM = 6;
export const SUMMARY_AFTERNOON_FROM = 12;
export const SUMMARY_EVENING_FROM = 18;
export const SUMMARY_HIGH_UNTIL = 18;

export type SummaryDayPart = "morning" | "afternoon" | "evening" | "overnight";

export type SummaryTime =
  | { kind: "clock"; time: string }
  | { kind: "day-part"; part: SummaryDayPart; tomorrow: boolean };

export type SummaryChance = "slight-chance" | "chance" | "plain";

export type SummarySky = "clear" | "partly-cloudy" | "cloudy" | "haze" | "fog" | "dust" | "smoke";

export interface SummaryPrecipitation {
  kind: "precipitation";
  condition: Condition;
  chance: SummaryChance;
  start?: SummaryTime;
  end?: SummaryTime;
}

export interface SummarySteadySky {
  kind: "steady-sky";
  sky: SummarySky;
}

export type SummaryClause = SummaryPrecipitation | SummarySteadySky;

export interface SummaryTemperature {
  kind: "high" | "low";
  celsius: number;
}

export interface SummaryDescription {
  span: "next-24-hours" | "remaining";
  clauses: SummaryClause[];
  temperature?: SummaryTemperature;
}

type PrecipitationType = "rain" | "sleet" | "snow";

interface Hour {
  point: HourlyPoint;
  ms: number;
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
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function localParts(ms: number, timeZone: string): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) parts[part.type] = part.value;
  return parts;
}

function local(ms: number, timeZone: string): { date: string; hour: number } {
  const parts = localParts(ms, timeZone);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

function roundToLocalHour(ms: number, timeZone: string): number {
  const intoHour = Number(localParts(ms, timeZone).minute) * 60 * 1000 + (ms % (60 * 1000));
  return ms - intoHour + (intoHour >= HOUR_MS / 2 ? HOUR_MS : 0);
}

function precipitationType(condition: Condition): PrecipitationType {
  if (condition.includes("snow")) return "snow";
  if (condition.includes("sleet")) return "sleet";
  return "rain";
}

function skyOf(condition: Condition): SummarySky {
  switch (condition) {
    case "clear":
    case "mostly-clear":
      return "clear";
    case "partly-cloudy":
      return "partly-cloudy";
    case "haze":
    case "fog":
    case "dust":
    case "smoke":
      return condition;
    default:
      return "cloudy";
  }
}

const SKY_ORDER: readonly SummarySky[] = ["clear", "partly-cloudy", "cloudy", "haze", "fog", "dust", "smoke"];

function mostCommon<T>(values: readonly T[], rank: (value: T) => number): T {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = values[0] as T;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && rank(value) > rank(best))) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function chanceOf(hours: readonly Hour[]): SummaryChance {
  const chances = hours.flatMap((h) => (h.point.precipitationChance === undefined ? [] : [h.point.precipitationChance]));
  if (chances.length === 0) return "plain";
  const highest = Math.max(...chances);
  if (highest < SUMMARY_SLIGHT_CHANCE_BELOW) return "slight-chance";
  if (highest < SUMMARY_CHANCE_BELOW) return "chance";
  return "plain";
}

function dayPartOf(hour: number): SummaryDayPart {
  if (hour < SUMMARY_MORNING_FROM) return "overnight";
  if (hour < SUMMARY_AFTERNOON_FROM) return "morning";
  if (hour < SUMMARY_EVENING_FROM) return "afternoon";
  return "evening";
}

function timeOf(changeMs: number, during: Hour, nowMs: number, today: string, timeZone: string): SummaryTime {
  if (changeMs - nowMs <= SUMMARY_CLOCK_TIME_HOURS * HOUR_MS) {
    return { kind: "clock", time: new Date(roundToLocalHour(changeMs, timeZone)).toISOString() };
  }
  const part = dayPartOf(during.hour);
  return { kind: "day-part", part, tomorrow: part !== "overnight" && during.date > today };
}

function stretches(hours: readonly Hour[]): Hour[][] {
  const result: Hour[][] = [];
  let current: Hour[] = [];
  for (const hour of hours) {
    const wet = isPrecipitationCondition(hour.point.condition);
    const previous = current.at(-1);
    const continues =
      wet &&
      previous !== undefined &&
      precipitationType(previous.point.condition) === precipitationType(hour.point.condition);
    if (!continues && current.length > 0) {
      result.push(current);
      current = [];
    }
    if (wet) current.push(hour);
  }
  if (current.length > 0) result.push(current);
  return result;
}

function precipitationClause(
  stretch: readonly Hour[],
  hours: readonly Hour[],
  nowMs: number,
  today: string,
  timeZone: string,
): SummaryPrecipitation {
  const first = stretch[0]!;
  const last = stretch.at(-1)!;
  const clause: SummaryPrecipitation = {
    kind: "precipitation",
    condition: mostCommon(
      stretch.map((h) => h.point.condition),
      severity,
    ),
    chance: chanceOf(stretch),
  };
  if (first.ms > nowMs) clause.start = timeOf(first.ms, first, nowMs, today, timeZone);
  if (last !== hours.at(-1)) clause.end = timeOf(last.ms + HOUR_MS, last, nowMs, today, timeZone);
  return clause;
}

function temperatureOf(hours: readonly Hour[], now: { date: string; hour: number }): SummaryTemperature | undefined {
  const daytime = now.hour >= SUMMARY_MORNING_FROM && now.hour < SUMMARY_HIGH_UNTIL;
  const inPeriod = daytime
    ? hours.filter((h) => h.date === now.date && h.hour < SUMMARY_HIGH_UNTIL)
    : hours.filter((h) => beforeMorning(h, now));
  const temperatures = inPeriod.flatMap((h) => (h.point.temperature === undefined ? [] : [h.point.temperature]));
  if (temperatures.length === 0) return undefined;
  return daytime
    ? { kind: "high", celsius: Math.max(...temperatures) }
    : { kind: "low", celsius: Math.min(...temperatures) };
}

function beforeMorning(h: Hour, now: { date: string; hour: number }): boolean {
  const morningDate = now.hour < SUMMARY_MORNING_FROM ? now.date : nextDate(now.date);
  return h.date < morningDate || (h.date === morningDate && h.hour < SUMMARY_MORNING_FROM);
}

function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 24 * HOUR_MS).toISOString().slice(0, 10);
}

export function describeForecast(
  hourly: readonly HourlyPoint[],
  now: Date,
  timeZone: string,
): SummaryDescription | undefined {
  const nowMs = now.getTime();
  const toMs = nowMs + SUMMARY_HOURS * HOUR_MS;
  const hours: Hour[] = hourly
    .map((point) => ({ point, ms: Date.parse(point.time) }))
    .filter(({ ms }) => ms + HOUR_MS > nowMs && ms < toMs)
    .sort((a, b) => a.ms - b.ms)
    .map(({ point, ms }) => ({ point, ms, ...local(ms, timeZone) }));
  const coveredMs = hours.length === 0 ? 0 : hours.at(-1)!.ms + HOUR_MS - nowMs;
  if (coveredMs < SUMMARY_MIN_HOURS * HOUR_MS) return undefined;

  const nowLocal = local(nowMs, timeZone);
  const wet = stretches(hours);
  const clauses: SummaryClause[] =
    wet.length > 0
      ? wet.slice(0, SUMMARY_MAX_CLAUSES).map((stretch) => precipitationClause(stretch, hours, nowMs, nowLocal.date, timeZone))
      : [
          {
            kind: "steady-sky",
            sky: mostCommon(
              hours.map((h) => skyOf(h.point.condition)),
              (sky) => SKY_ORDER.indexOf(sky),
            ),
          },
        ];

  const description: SummaryDescription = {
    span: coveredMs >= SUMMARY_HOURS * HOUR_MS ? "next-24-hours" : "remaining",
    clauses,
  };
  const temperature = temperatureOf(hours, nowLocal);
  if (temperature) description.temperature = temperature;
  return description;
}
