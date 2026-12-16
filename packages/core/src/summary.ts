import { isPrecipitationCondition, severity } from "./conditions.ts";
import type { Condition } from "./conditions.ts";
import type { HourlyPoint } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

/** The forecast summary covers this many hours from the current hour. */
export const SUMMARY_HOURS = 24;
/** With fewer hours than this left from now, there is no forecast summary. */
export const SUMMARY_MIN_HOURS = 6;
/** A change this many hours from now or sooner gets a clock time; later ones get a day part. */
export const SUMMARY_CLOCK_TIME_HOURS = 6;
/** A precipitation chance below this is a "slight chance". */
export const SUMMARY_SLIGHT_CHANCE_BELOW = 30;
/** A precipitation chance below this (and from the slight-chance step) is a "chance"; from it, plain. */
export const SUMMARY_CHANCE_BELOW = 60;
/** At most this many weather clauses; the temperature comes on top. */
export const SUMMARY_MAX_CLAUSES = 2;
/** Day parts start at these local hours: morning, afternoon, evening, overnight (of the same night). */
export const SUMMARY_MORNING_FROM = 6;
export const SUMMARY_AFTERNOON_FROM = 12;
export const SUMMARY_EVENING_FROM = 18;
/** The temperature tail is today's high from 06:00 up to this hour, and tonight's low otherwise. */
export const SUMMARY_HIGH_UNTIL = 18;

export type SummaryDayPart = "morning" | "afternoon" | "evening" | "overnight";

/**
 * When something changes: a clock time (the hour it happens, within a few hours of now), or a day part.
 * "overnight" is always the coming night (00–06), never "tomorrow"; the other day parts are tomorrow
 * when they fall on the next local date.
 */
export type SummaryTime =
  | { kind: "clock"; time: string }
  | { kind: "day-part"; part: SummaryDayPart; tomorrow: boolean };

/** How sure the precipitation is: "slight-chance" under 30%, "chance" from 30% to 59%, "plain" from 60% or without a chance. */
export type SummaryChance = "slight-chance" | "chance" | "plain";

/** Sky conditions as the forecast summary names them: changes within one group aren't reported. */
export type SummarySky = "clear" | "partly-cloudy" | "cloudy" | "haze" | "fog" | "dust" | "smoke";

/**
 * A stretch of precipitation of one type. Without `start` it is falling now; without `end` it lasts to
 * the end of the hours the summary covers.
 */
export interface SummaryPrecipitation {
  kind: "precipitation";
  condition: Condition;
  chance: SummaryChance;
  start?: SummaryTime;
  end?: SummaryTime;
}

/** The same sky over all the hours the summary covers. */
export interface SummarySteadySky {
  kind: "steady-sky";
  sky: SummarySky;
}

export type SummaryClause = SummaryPrecipitation | SummarySteadySky;

/** Today's high (06:00–18:00 local time) or tonight's low (otherwise), in °C. */
export interface SummaryTemperature {
  kind: "high" | "low";
  celsius: number;
}

/**
 * The language-free forecast summary: what a language's wording turns into a sentence. It holds no
 * words, units or locale.
 */
export interface SummaryDescription {
  /** "next-24-hours" when all 24 hours are there; "remaining" when the forecast runs out sooner. */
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
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function local(ms: number, timeZone: string): { date: string; hour: number } {
  const parts: Record<string, string> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) parts[part.type] = part.value;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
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
  let best = values[0]!;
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

/**
 * The time of a change at `changeMs`. `during` is the hour whose day part names it: the first wet hour
 * for a start, the last wet hour for an end.
 */
function timeOf(changeMs: number, during: Hour, nowMs: number, today: string): SummaryTime {
  if (changeMs - nowMs <= SUMMARY_CLOCK_TIME_HOURS * HOUR_MS) {
    return { kind: "clock", time: new Date(Math.round(changeMs / HOUR_MS) * HOUR_MS).toISOString() };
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
  if (first !== hours[0]) clause.start = timeOf(first.ms, first, nowMs, today);
  if (last !== hours.at(-1)) clause.end = timeOf(last.ms + HOUR_MS, last, nowMs, today);
  return clause;
}

function temperatureOf(hours: readonly Hour[], now: { date: string; hour: number }): SummaryTemperature | undefined {
  const daytime = now.hour >= SUMMARY_MORNING_FROM && now.hour < SUMMARY_HIGH_UNTIL;
  const inPeriod = daytime
    ? hours.filter((h) => h.date === now.date && h.hour < SUMMARY_HIGH_UNTIL)
    : hours.slice(0, untilMorning(hours));
  const temperatures = inPeriod.flatMap((h) => (h.point.temperature === undefined ? [] : [h.point.temperature]));
  if (temperatures.length === 0) return undefined;
  return daytime
    ? { kind: "high", celsius: Math.max(...temperatures) }
    : { kind: "low", celsius: Math.min(...temperatures) };
}

/** How many hours from now come before the next 06:00. */
function untilMorning(hours: readonly Hour[]): number {
  const index = hours.findIndex((h, i) => i > 0 && h.hour === SUMMARY_MORNING_FROM);
  return index === -1 ? hours.length : index;
}

/**
 * The forecast summary's description of the next 24 hours, from the hourly forecast, the current time
 * and the place's time zone. Nothing when fewer than 6 hours from now are left.
 */
export function describeForecast(
  hourly: readonly HourlyPoint[],
  now: Date,
  timeZone: string,
): SummaryDescription | undefined {
  const nowMs = now.getTime();
  const fromMs = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const toMs = fromMs + SUMMARY_HOURS * HOUR_MS;
  const hours: Hour[] = hourly
    .map((point) => ({ point, ms: Date.parse(point.time) }))
    .filter(({ ms }) => ms >= fromMs && ms < toMs)
    .sort((a, b) => a.ms - b.ms)
    .map(({ point, ms }) => ({ point, ms, ...local(ms, timeZone) }));
  if (hours.length < SUMMARY_MIN_HOURS) return undefined;

  const nowLocal = local(nowMs, timeZone);
  const wet = stretches(hours);
  const clauses: SummaryClause[] =
    wet.length > 0
      ? wet.slice(0, SUMMARY_MAX_CLAUSES).map((stretch) => precipitationClause(stretch, hours, nowMs, nowLocal.date))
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
    span: hours.length >= SUMMARY_HOURS ? "next-24-hours" : "remaining",
    clauses,
  };
  const temperature = temperatureOf(hours, nowLocal);
  if (temperature) description.temperature = temperature;
  return description;
}
