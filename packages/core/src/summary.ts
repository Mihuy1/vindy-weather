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
export const SUMMARY_SKY_MIN_HOURS = 3;
export const SUMMARY_WINDY_FROM = 10.8;
export const SUMMARY_STRONG_WINDS_FROM = 17.2;

export type SummaryDayPart = "morning" | "afternoon" | "evening" | "overnight";

export type SummaryTime =
  | { kind: "clock"; time: string }
  | { kind: "day-part"; part: SummaryDayPart; tomorrow: boolean };

export type SummaryDayPartTime = Extract<SummaryTime, { kind: "day-part" }>;

export type SummaryChance = "slight-chance" | "chance" | "plain";

export type SummarySky = "sunny" | "clear" | "partly-cloudy" | "cloudy" | "haze" | "fog" | "dust" | "smoke";

export interface SummaryPrecipitation {
  kind: "precipitation";
  condition: Condition;
  chance: SummaryChance;
  start?: SummaryTime;
  end?: SummaryTime;
  then?: SummaryFollowingSky;
}

export interface SummaryFollowingSky {
  sky: SummarySky;
  during?: SummaryDayPartTime;
}

export interface SummarySteadySky {
  kind: "steady-sky";
  sky: SummarySky;
}

export interface SummarySkyChange {
  kind: "sky-change";
  sky: SummarySky;
  during?: SummaryDayPartTime;
  then: SummarySky;
  from: SummaryTime;
}

export interface SummaryFog {
  kind: "fog";
  start?: SummaryTime;
  end?: SummaryTime;
}

export type SummaryWindBand = "windy" | "strong-winds";

export interface SummaryWind {
  kind: "wind";
  band: SummaryWindBand;
  gust?: number;
}

export type SummaryClause = SummaryPrecipitation | SummarySteadySky | SummarySkyChange | SummaryFog | SummaryWind;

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

type SkyGroup = Exclude<SummarySky, "sunny">;

interface SkyRun {
  group: SkyGroup;
  hours: Hour[];
}

function skyOf(condition: Condition): SkyGroup {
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

function dayPartTimeOf(hour: Hour, today: string): SummaryDayPartTime {
  const part = dayPartOf(hour.hour);
  return { kind: "day-part", part, tomorrow: part !== "overnight" && hour.date > today };
}

function mostlyDuring(hours: readonly Hour[], today: string): SummaryDayPartTime | undefined {
  const counts = new Map<string, { time: SummaryDayPartTime; count: number }>();
  for (const hour of hours) {
    const time = dayPartTimeOf(hour, today);
    const key = `${time.part}-${hour.date}`;
    const entry = counts.get(key) ?? { time, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  const best = [...counts.values()].reduce((a, b) => (b.count > a.count ? b : a));
  return best.count * 2 >= hours.length ? best.time : undefined;
}

function skyRuns(hours: readonly Hour[]): SkyRun[] {
  const runs: SkyRun[] = [];
  for (const hour of hours) {
    const group = skyOf(hour.point.condition);
    const last = runs.at(-1);
    if (last?.group === group) last.hours.push(hour);
    else runs.push({ group, hours: [hour] });
  }
  const merged: SkyRun[] = [];
  for (const run of runs) {
    const previous = merged.at(-1);
    if (previous && (previous.group === run.group || run.hours.length < SUMMARY_SKY_MIN_HOURS)) {
      previous.hours.push(...run.hours);
    } else if (previous && previous.hours.length < SUMMARY_SKY_MIN_HOURS) {
      merged[merged.length - 1] = { group: run.group, hours: [...previous.hours, ...run.hours] };
    } else {
      merged.push({ group: run.group, hours: [...run.hours] });
    }
  }
  return merged;
}

function skyName(run: SkyRun): SummarySky {
  if (run.group !== "clear") return run.group;
  const daylight = run.hours.filter((h) => h.point.isDaylight === true).length;
  return daylight * 2 > run.hours.length ? "sunny" : "clear";
}

function skyClause(hours: readonly Hour[], nowMs: number, today: string, timeZone: string): SummarySteadySky | SummarySkyChange {
  const [first, second] = skyRuns(hours) as [SkyRun, SkyRun | undefined];
  if (!second) return { kind: "steady-sky", sky: skyName(first) };
  const clause: SummarySkyChange = {
    kind: "sky-change",
    sky: skyName(first),
    then: skyName(second),
    from: timeOf(second.hours[0]!.ms, second.hours[0]!, nowMs, today, timeZone),
  };
  const during = mostlyDuring(first.hours, today);
  const { from } = clause;
  const sameAsFrom = from.kind === "day-part" && during?.part === from.part && during.tomorrow === from.tomorrow;
  if (during && !sameAsFrom) clause.during = during;
  return clause;
}

function followingSky(after: readonly Hour[], today: string): SummaryFollowingSky | undefined {
  const run = skyRuns(after)[0];
  if (!run) return undefined;
  const following: SummaryFollowingSky = { sky: skyName(run) };
  const during = mostlyDuring(run.hours, today);
  if (during) following.during = during;
  return following;
}

function fogClause(hours: readonly Hour[], nowMs: number, today: string, timeZone: string): SummaryFog | undefined {
  const foggy = hours.filter((h) => h.point.condition === "fog");
  const first = foggy[0];
  const last = foggy.at(-1);
  if (!first || !last) return undefined;
  const clause: SummaryFog = { kind: "fog" };
  if (first.ms > nowMs) clause.start = timeOf(first.ms, first, nowMs, today, timeZone);
  if (last !== hours.at(-1)) clause.end = timeOf(last.ms + HOUR_MS, last, nowMs, today, timeZone);
  return clause;
}

function mentionsFog(clause: SummaryClause): boolean {
  switch (clause.kind) {
    case "precipitation":
      return clause.then?.sky === "fog";
    case "steady-sky":
      return clause.sky === "fog";
    case "sky-change":
      return clause.sky === "fog" || clause.then === "fog";
    default:
      return clause.kind === "fog";
  }
}

function windClause(hours: readonly Hour[]): SummaryWind | undefined {
  const speeds = hours.flatMap((h) => (h.point.windSpeed === undefined ? [] : [h.point.windSpeed]));
  if (speeds.length === 0) return undefined;
  const strongest = Math.max(...speeds);
  if (strongest < SUMMARY_WINDY_FROM) return undefined;
  const clause: SummaryWind = { kind: "wind", band: strongest >= SUMMARY_STRONG_WINDS_FROM ? "strong-winds" : "windy" };
  const gusts = hours.flatMap((h) => (h.point.windGust === undefined ? [] : [h.point.windGust]));
  if (gusts.length > 0) clause.gust = Math.max(...gusts);
  return clause;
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
  const weather: SummaryClause[] =
    wet.length > 0
      ? wet.slice(0, SUMMARY_MAX_CLAUSES).map((stretch) => precipitationClause(stretch, hours, nowMs, nowLocal.date, timeZone))
      : [skyClause(hours, nowMs, nowLocal.date, timeZone)];
  const lastStretch = wet.at(-1);
  const lastPrecipitation = weather.at(-1);
  if (lastStretch && lastPrecipitation?.kind === "precipitation" && wet.length <= SUMMARY_MAX_CLAUSES) {
    const then = followingSky(hours.slice(hours.indexOf(lastStretch.at(-1)!) + 1), nowLocal.date);
    if (then) lastPrecipitation.then = then;
  }
  const fog = weather.some(mentionsFog) ? undefined : fogClause(hours, nowMs, nowLocal.date, timeZone);
  const clauses = fog ? [...weather.slice(0, SUMMARY_MAX_CLAUSES - 1), fog] : weather;
  const wind = windClause(hours);
  if (wind && clauses.length < SUMMARY_MAX_CLAUSES) clauses.push(wind);

  const description: SummaryDescription = {
    span: coveredMs >= SUMMARY_HOURS * HOUR_MS ? "next-24-hours" : "remaining",
    clauses,
  };
  const temperature = temperatureOf(hours, nowLocal);
  if (temperature) description.temperature = temperature;
  return description;
}
