import { isPrecipitationCondition, severity } from "./conditions.ts";
import type { Condition } from "./conditions.ts";
import type { ForecastInterval, HourlyPoint } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

export const SUMMARY_HOURS = 24;
export const SUMMARY_MIN_HOURS = 6;
export const SUMMARY_MAX_INTERVAL_HOURS = 6;
export const SUMMARY_CLOCK_TIME_HOURS = 6;
export const SUMMARY_SLIGHT_CHANCE_BELOW = 30;
export const SUMMARY_CHANCE_BELOW = 60;
export const SUMMARY_MAX_CLAUSES = 2;
export const SUMMARY_MAX_GAP_HOURS = 2;
export const SUMMARY_ON_AND_OFF_GAPS = 2;
export const SUMMARY_MORNING_FROM = 6;
export const SUMMARY_AFTERNOON_FROM = 12;
export const SUMMARY_EVENING_FROM = 18;
export const SUMMARY_HIGH_FROM = 3;
export const SUMMARY_LOW_FROM = 17;
export const SUMMARY_HIGH_HOURS_UNTIL = 18;
export const SUMMARY_LOW_HOURS_UNTIL = 6;
export const SUMMARY_SKY_MIN_HOURS = 3;
export const SUMMARY_MAX_SKIES = 4;
export const SUMMARY_WINDY_FROM = 10.8;
export const SUMMARY_STRONG_WINDS_FROM = 17.2;

export type SummaryDayPart = "morning" | "afternoon" | "evening" | "overnight";

export type SummaryTime =
  | { kind: "clock"; time: string }
  | { kind: "day-part"; part: SummaryDayPart; tomorrow: boolean };

export type SummaryDayPartTime = Extract<SummaryTime, { kind: "day-part" }>;

export type SummaryChance = "slight-chance" | "chance" | "plain";

export type SummarySky = "sunny" | "clear" | "partly-cloudy" | "cloudy" | "haze" | "fog" | "dust" | "smoke";

export interface SummaryPrecipitationSpell {
  start: SummaryTime;
  end?: SummaryTime;
  onAndOff?: boolean;
}

export interface SummaryThunderSpell {
  chance: SummaryChance;
  start?: SummaryTime;
  end?: SummaryTime;
}

export interface SummaryThunder extends SummaryThunderSpell {
  again?: SummaryThunderSpell;
}

export interface SummaryPrecipitation {
  kind: "precipitation";
  condition: Condition;
  chance: SummaryChance;
  start?: SummaryTime;
  end?: SummaryTime;
  onAndOff?: boolean;
  before?: SummaryLeadingSky;
  again?: SummaryPrecipitationSpell;
  thunder?: SummaryThunder;
  then?: SummaryFollowingSky;
}

export interface SummaryLeadingSky {
  sky: SummarySky;
  during?: SummaryDayPartTime;
  through?: SummaryDayPartTime;
}

export interface SummaryFollowingSky {
  sky: SummarySky;
  during?: SummaryDayPartTime;
}

export interface SummaryPrecipitationSide {
  condition: Condition;
  chance: SummaryChance;
  onAndOff?: boolean;
}

export interface SummaryPrecipitationChange {
  kind: "precipitation-change";
  from: SummaryPrecipitationSide;
  to: SummaryPrecipitationSide;
  start?: SummaryTime;
  at: SummaryTime;
  end?: SummaryTime;
  thunder?: SummaryThunder;
}

export interface SummarySteadySky {
  kind: "steady-sky";
  sky: SummarySky;
}

export interface SummaryFirstSky {
  sky: SummarySky;
  during?: SummaryDayPartTime;
}

export interface SummaryLaterSky {
  sky: SummarySky;
  from: SummaryTime;
  during?: SummaryDayPartTime;
  repeatsDayPart?: true;
}

export interface SummarySkyChange {
  kind: "sky-change";
  skies: [SummaryFirstSky, SummaryLaterSky, ...SummaryLaterSky[]];
  more?: true;
}

export interface SummaryFogSpell {
  start?: SummaryTime;
  end?: SummaryTime;
}

export interface SummaryFog extends SummaryFogSpell {
  kind: "fog";
  again?: SummaryFogSpell;
  afterFoggySky?: true;
}

export type SummaryWindBand = "windy" | "strong-winds";

export interface SummaryWind {
  kind: "wind";
  band: SummaryWindBand;
  gust?: number;
}

export type SummaryClause =
  | SummaryPrecipitation
  | SummaryPrecipitationChange
  | SummarySteadySky
  | SummarySkyChange
  | SummaryFog
  | SummaryWind;

export type SummaryTemperature =
  | { kind: "high" | "low"; celsius: number }
  | { kind: "range"; highCelsius: number; lowCelsius: number };

export type SummarySpan = "next-24-hours" | "remaining" | "day";

export interface SummaryDescription {
  span: SummarySpan;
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

interface LocalTime {
  date: string;
  hour: number;
}

function local(ms: number, timeZone: string): LocalTime {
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

const SKY_ORDER: readonly SkyGroup[] = ["clear", "partly-cloudy", "cloudy", "haze", "fog", "dust", "smoke"];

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

function timeOf(changeMs: number, during: Hour, ctx: Context): SummaryTime {
  if (hasClockTime(changeMs, ctx)) return clockTimeOf(changeMs, ctx);
  return dayPartTimeOf(during, ctx.today, ctx.fullDay);
}

function hasClockTime(ms: number, ctx: Context): boolean {
  return !ctx.fullDay && ms - ctx.nowMs <= SUMMARY_CLOCK_TIME_HOURS * HOUR_MS;
}

function clockTimeOf(ms: number, ctx: Context): SummaryTime {
  return { kind: "clock", time: new Date(roundToLocalHour(ms, ctx.timeZone)).toISOString() };
}

function sameDayPart(a: SummaryDayPartTime, b: SummaryDayPartTime): boolean {
  return a.part === b.part && a.tomorrow === b.tomorrow;
}

function clockTimeSharesDayPart(change: Hour, end: Hour, ctx: Context): boolean {
  if (!hasClockTime(change.ms, ctx)) return false;
  const endPart = dayPartTimeOf(end, ctx.today, ctx.fullDay);
  const rounded = local(roundToLocalHour(change.ms, ctx.timeZone), ctx.timeZone);
  return [change, rounded].some((time) => sameDayPart(dayPartTimeOf(time, ctx.today, ctx.fullDay), endPart));
}

function dayPartTimeOf(hour: LocalTime, today: LocalTime, fullDay: boolean): SummaryDayPartTime {
  const part = dayPartOf(hour.hour);
  if (fullDay) return { kind: "day-part", part, tomorrow: false };
  const nightUnderWay = dayPartOf(today.hour) === "overnight";
  return { kind: "day-part", part, tomorrow: hour.date > today.date && (part !== "overnight" || nightUnderWay) };
}

function mostlyDuring(hours: readonly Hour[], today: LocalTime, fullDay: boolean): SummaryDayPartTime | undefined {
  const counts = new Map<string, { time: SummaryDayPartTime; count: number }>();
  for (const hour of hours) {
    const time = dayPartTimeOf(hour, today, fullDay);
    const key = `${time.part}-${hour.date}`;
    const entry = counts.get(key) ?? { time, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  const best = [...counts.values()].reduce((a, b) => (b.count > a.count ? b : a));
  return best.count * 2 >= hours.length ? best.time : undefined;
}

function representative(hours: readonly Hour[]): SkyGroup {
  return mostCommon(
    hours.map((h) => skyOf(h.point.condition)),
    (group) => SKY_ORDER.indexOf(group),
  );
}

function skyRuns(hours: readonly Hour[]): SkyRun[] {
  if (hours.length === 0) return [];
  const exact: SkyRun[] = [];
  for (const hour of hours) {
    const group = skyOf(hour.point.condition);
    const last = exact.at(-1);
    if (last?.group === group) last.hours.push(hour);
    else exact.push({ group, hours: [hour] });
  }
  const runs: SkyRun[] = [];
  let pending: Hour[] = [];
  for (const run of exact) {
    const previous = runs.at(-1);
    if (previous && (previous.group === run.group || run.hours.length < SUMMARY_SKY_MIN_HOURS)) {
      previous.hours.push(...run.hours);
    } else if (run.hours.length < SUMMARY_SKY_MIN_HOURS) {
      pending.push(...run.hours);
    } else {
      runs.push({ group: run.group, hours: [...pending, ...run.hours] });
      pending = [];
    }
  }
  return runs.length > 0 ? runs : [{ group: representative(hours), hours: [...hours] }];
}

function skyName(run: SkyRun): SummarySky {
  if (run.group !== "clear") return run.group;
  const daylight = run.hours.filter((h) => h.point.isDaylight === true).length;
  return daylight * 2 > run.hours.length ? "sunny" : "clear";
}

function skyClause(ctx: Context): SummarySteadySky | SummarySkyChange {
  const runs = skyRuns(ctx.hours);
  const [first, second, ...others] = runs.slice(0, SUMMARY_MAX_SKIES) as [SkyRun, ...SkyRun[]];
  const opening: SummaryFirstSky = { sky: skyName(first) };
  if (!second) return { kind: "steady-sky", ...opening };
  const during = mostlyDuring(first.hours, ctx.today, ctx.fullDay);
  if (others.length === 0) {
    const later = laterSky(second, true, ctx);
    const repeated = during && later.from.kind === "day-part" && sameDayPart(during, later.from);
    if (during && !repeated) opening.during = during;
    return { kind: "sky-change", skies: [opening, later] };
  }
  if (during) opening.during = during;
  const later = [second, ...others].map((run, i) => laterSky(run, i === others.length, ctx));
  let given = during;
  for (const sky of later) {
    const part = givenDayPart(sky, ctx);
    if (sky.from.kind === "day-part" && given && sameDayPart(given, part)) sky.repeatsDayPart = true;
    given = part;
  }
  const clause: SummarySkyChange = { kind: "sky-change", skies: [opening, later[0]!, ...later.slice(1)] };
  if (runs.length > SUMMARY_MAX_SKIES) clause.more = true;
  return clause;
}

function laterSky(run: SkyRun, isLast: boolean, ctx: Context): SummaryLaterSky {
  const start = run.hours[0]!;
  const later: SummaryLaterSky = { sky: skyName(run), from: timeOf(start.ms, start, ctx) };
  const during = isLast ? undefined : mostlyDuring(run.hours, ctx.today, ctx.fullDay);
  if (during) later.during = during;
  return later;
}

function givenDayPart({ from, during }: SummaryLaterSky, ctx: Context): SummaryDayPartTime {
  if (from.kind === "day-part") return during ?? from;
  return dayPartTimeOf(local(Date.parse(from.time), ctx.timeZone), ctx.today, ctx.fullDay);
}

function followingSky(after: readonly Hour[], wetUntil: Hour, ctx: Context): SummaryFollowingSky | undefined {
  const run = skyRuns(after)[0];
  if (!run || run.hours.length < SUMMARY_SKY_MIN_HOURS) return undefined;
  const following: SummaryFollowingSky = { sky: skyName(run) };
  const during = mostlyDuring(run.hours, ctx.today, ctx.fullDay);
  if (during && !sameDayPart(during, dayPartTimeOf(wetUntil, ctx.today, ctx.fullDay))) following.during = during;
  return following;
}

function leadingSky(before: readonly Hour[], wetFrom: Hour, ctx: Context): SummaryLeadingSky | undefined {
  const runs = skyRuns(before);
  const run = runs[0];
  if (runs.length !== 1 || !run || run.hours.length < SUMMARY_SKY_MIN_HOURS) return undefined;
  const leading: SummaryLeadingSky = { sky: skyName(run) };
  const parts: SummaryDayPartTime[] = [];
  for (const hour of run.hours) {
    const time = dayPartTimeOf(hour, ctx.today, ctx.fullDay);
    const last = parts.at(-1);
    if (!last || !sameDayPart(last, time)) parts.push(time);
  }
  const wetPart = dayPartTimeOf(wetFrom, ctx.today, ctx.fullDay);
  const last = parts.at(-1);
  if (parts.length > 1 && last && sameDayPart(last, wetPart)) parts.pop();
  const [during, through] = parts;
  if (during && parts.length <= 2) leading.during = during;
  if (through && parts.length === 2) leading.through = through;
  return leading;
}

function fogSpells(hours: readonly Hour[]): Hour[][] {
  const spells: Hour[][] = [];
  for (const hour of hours) {
    if (hour.point.condition !== "fog") continue;
    const spell = spells.at(-1);
    const last = spell?.at(-1);
    if (spell && last && hour.ms - (last.ms + HOUR_MS) < SUMMARY_SKY_MIN_HOURS * HOUR_MS) spell.push(hour);
    else spells.push([hour]);
  }
  return spells;
}

function fogClause(spells: readonly Hour[][], told: readonly Hour[], ctx: Context): SummaryFog | undefined {
  const untold = spells.filter((spell) => !spell.some((hour) => told.includes(hour)));
  const first = untold[0];
  if (!first) return undefined;
  const spell = (from: Hour, to: Hour) => timed<SummaryFogSpell>({}, from, to, ctx);
  const last = untold.at(-1)!.at(-1)!;
  if (first !== spells[0]) {
    const rest = spells.slice(spells.indexOf(first));
    const nextTold = rest.findIndex((candidate) => !untold.includes(candidate));
    const beforeTold = nextTold === -1 ? rest : rest.slice(0, nextTold);
    const afterTold = untold.slice(untold.indexOf(first) + beforeTold.length);
    const clause: SummaryFog = { kind: "fog", ...spell(first[0]!, beforeTold.at(-1)!.at(-1)!), afterFoggySky: true };
    if (afterTold.length > 0) clause.again = spell(afterTold[0]![0]!, last);
    return clause;
  }
  const clause: SummaryFog = { kind: "fog", ...spell(first[0]!, first.at(-1)!) };
  const second = untold[1];
  if (second) clause.again = spell(second[0]!, last);
  return clause;
}

function foggyRuns(runs: readonly SkyRun[]): Hour[] {
  return runs.flatMap((run) => (run.group === "fog" ? run.hours : []));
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

interface Stretch {
  type: PrecipitationType;
  hours: Hour[];
  gaps: number;
}

interface Context {
  hours: readonly Hour[];
  nowMs: number;
  today: LocalTime;
  timeZone: string;
  fullDay: boolean;
}

function stretches(hours: readonly Hour[]): Stretch[] {
  const result: Stretch[] = [];
  let current: Stretch | undefined;
  for (const hour of hours) {
    if (!isPrecipitationCondition(hour.point.condition)) continue;
    const type = precipitationType(hour.point.condition);
    if (current && current.type === type) {
      const gapHours = (hour.ms - current.hours.at(-1)!.ms) / HOUR_MS - 1;
      if (gapHours <= SUMMARY_MAX_GAP_HOURS) {
        if (gapHours > 0) current.gaps += 1;
        current.hours.push(hour);
        continue;
      }
    }
    if (current) result.push(current);
    current = { type, hours: [hour], gaps: 0 };
  }
  if (current) result.push(current);
  return result;
}

function stretchCondition(stretch: Stretch): Condition {
  return mostCommon(
    stretch.hours.map((h) => h.point.condition),
    severity,
  );
}

function thunderHours(hours: readonly Hour[]): Hour[] {
  return hours.filter((h) => h.point.condition === "thundershowers");
}

function unnamedThunder(stretch: Stretch): Hour[] {
  return stretchCondition(stretch) === "thundershowers" ? [] : thunderHours(stretch.hours);
}

function startOf(hour: Hour, ctx: Context): SummaryTime | undefined {
  return hour.ms > ctx.nowMs ? timeOf(hour.ms, hour, ctx) : undefined;
}

function endOf(hour: Hour, changes: readonly Hour[], ctx: Context): SummaryTime | undefined {
  if (ctx.fullDay) return timeOf(hour.ms, hour, ctx);
  if (hour === ctx.hours.at(-1)) return undefined;
  const endMs = hour.ms + HOUR_MS;
  const upcoming = changes.filter((change) => change.ms > ctx.nowMs);
  if (upcoming.some((change) => clockTimeSharesDayPart(change, hour, ctx))) return clockTimeOf(endMs, ctx);
  return timeOf(endMs, hour, ctx);
}

function timed<T extends { start?: SummaryTime; end?: SummaryTime }>(
  target: T,
  from: Hour,
  to: Hour,
  ctx: Context,
  turn?: Hour,
): T {
  if (ctx.fullDay) {
    if (from === ctx.hours[0] && to === ctx.hours.at(-1)) return target;
    target.start = timeOf(from.ms, from, ctx);
    target.end = timeOf(to.ms, to, ctx);
    return target;
  }
  const start = startOf(from, ctx);
  const end = endOf(to, turn ? [from, turn] : [from], ctx);
  if (start) target.start = start;
  if (end) target.end = end;
  return target;
}

function thunderSpell(hours: readonly Hour[], ctx: Context): SummaryThunderSpell {
  return timed<SummaryThunderSpell>({ chance: chanceOf(hours) }, hours[0]!, hours.at(-1)!, ctx);
}

function thunderOf(own: readonly Hour[], later: readonly Hour[], ctx: Context): SummaryThunder | undefined {
  if (own.length === 0) return later.length === 0 ? undefined : thunderSpell(later, ctx);
  const thunder: SummaryThunder = thunderSpell(own, ctx);
  if (later.length > 0) thunder.again = thunderSpell(later, ctx);
  return thunder;
}

function side(stretch: Stretch): SummaryPrecipitationSide {
  const result: SummaryPrecipitationSide = { condition: stretchCondition(stretch), chance: chanceOf(stretch.hours) };
  if (stretch.gaps >= SUMMARY_ON_AND_OFF_GAPS) result.onAndOff = true;
  return result;
}

interface Unit {
  stretches: Stretch[];
  thunder: Hour[];
  laterThunder: Hour[];
  build: (ctx: Context) => SummaryPrecipitation | SummaryPrecipitationChange;
}

function precipitationClause(stretch: Stretch, again: Stretch | undefined, ctx: Context): SummaryPrecipitation {
  const { condition, chance, onAndOff } = side(stretch);
  const clause = timed<SummaryPrecipitation>({ kind: "precipitation", condition, chance }, stretch.hours[0]!, stretch.hours.at(-1)!, ctx);
  if (onAndOff) clause.onAndOff = true;
  if (again) {
    const from = again.hours[0]!;
    const spell: SummaryPrecipitationSpell = { start: timeOf(from.ms, from, ctx) };
    const end = endOf(again.hours.at(-1)!, [from], ctx);
    if (end) spell.end = end;
    if (again.gaps >= SUMMARY_ON_AND_OFF_GAPS) spell.onAndOff = true;
    clause.again = spell;
  }
  return clause;
}

function precipitationChangeClause(first: Stretch, second: Stretch, ctx: Context): SummaryPrecipitationChange {
  const turn = second.hours[0]!;
  return timed<SummaryPrecipitationChange>(
    {
      kind: "precipitation-change",
      from: side(first),
      to: side(second),
      at: timeOf(turn.ms, turn, ctx),
    },
    first.hours[0]!,
    second.hours.at(-1)!,
    ctx,
    turn,
  );
}

function sameWording(first: Stretch, second: Stretch): boolean {
  const a = side(first);
  const b = side(second);
  return a.condition === b.condition && a.chance === b.chance;
}

function unit(stretches: Stretch[], thunder: Hour[], build: Unit["build"]): Unit {
  return { stretches, thunder, laterThunder: [], build };
}

function units(wet: readonly Stretch[]): Unit[] {
  const result: Unit[] = [];
  for (let i = 0; i < wet.length; ) {
    const first = wet[i]!;
    const next = wet[i + 1];
    const firstThunder = unnamedThunder(first);
    if (next && next.type !== first.type && next.hours[0]!.ms - first.hours.at(-1)!.ms <= HOUR_MS) {
      const thunder = [...firstThunder, ...unnamedThunder(next)];
      result.push(unit([first, next], thunder, (ctx) => precipitationChangeClause(first, next, ctx)));
      i += 2;
    } else if (next?.type === first.type && sameWording(first, next) && [...firstThunder, ...unnamedThunder(next)].length === 0) {
      result.push(unit([first, next], [], (ctx) => precipitationClause(first, next, ctx)));
      i += 2;
    } else {
      result.push(unit([first], firstThunder, (ctx) => precipitationClause(first, undefined, ctx)));
      i += 1;
    }
  }
  return result;
}

function hasThunder(unit: Unit): boolean {
  return unit.stretches.some((stretch) => thunderHours(stretch.hours).length > 0);
}

function keptUnits(all: readonly Unit[], room: number): Unit[] {
  if (all.length <= room) return [...all];
  const thundery = all.filter(hasThunder);
  const chosen = new Set(thundery.slice(0, room));
  for (const unit of all) {
    if (chosen.size >= room) break;
    chosen.add(unit);
  }
  const kept = all.filter((unit) => chosen.has(unit));
  const host = kept.findLast(hasThunder);
  if (host) {
    const dropped = thundery.filter((unit) => !chosen.has(unit));
    host.laterThunder = dropped.flatMap((unit) => unit.stretches.flatMap((stretch) => thunderHours(stretch.hours)));
  }
  return kept;
}

function precipitationClauses(wet: readonly Stretch[], room: number, ctx: Context): { clauses: SummaryClause[]; foggy: Hour[] } {
  const kept = keptUnits(units(wet), room);
  const clauses = kept.map((unit) => {
    const clause = unit.build(ctx);
    const thunder = thunderOf(unit.thunder, unit.laterThunder, ctx);
    if (thunder) clause.thunder = thunder;
    return clause;
  });
  const foggy: Hour[] = [];
  const first = clauses[0];
  const wetFrom = wet[0]!.hours[0]!;
  if (first?.kind === "precipitation" && first.start && kept[0]!.stretches[0] === wet[0]) {
    const dry = ctx.hours.slice(0, ctx.hours.indexOf(wetFrom));
    const before = leadingSky(dry, wetFrom, ctx);
    if (before) first.before = before;
    if (before?.sky === "fog") foggy.push(...dry);
  }
  const last = clauses.at(-1);
  const lastStretch = wet.at(-1)!;
  if (last?.kind === "precipitation" && !last.again && !last.thunder && kept.at(-1)!.stretches.includes(lastStretch)) {
    const wetUntil = lastStretch.hours.at(-1)!;
    const after = ctx.hours.slice(ctx.hours.indexOf(wetUntil) + 1);
    const then = followingSky(after, wetUntil, ctx);
    if (then && then.sky !== last.before?.sky) last.then = then;
    if (last.then?.sky === "fog") foggy.push(...foggyRuns(skyRuns(after).slice(0, 1)));
  }
  return { clauses, foggy };
}

function weatherClauses(ctx: Context): SummaryClause[] {
  const wet = stretches(ctx.hours);
  const spells = fogSpells(ctx.hours);
  if (wet.length === 0) {
    const sky = skyClause(ctx);
    const fog = fogClause(spells, foggyRuns(skyRuns(ctx.hours).slice(0, SUMMARY_MAX_SKIES)), ctx);
    return fog ? [sky, fog] : [sky];
  }
  const full = precipitationClauses(wet, SUMMARY_MAX_CLAUSES, ctx);
  if (!fogClause(spells, full.foggy, ctx)) return full.clauses;
  const fewer = precipitationClauses(wet, SUMMARY_MAX_CLAUSES - 1, ctx);
  const fog = fogClause(spells, fewer.foggy, ctx);
  return fog ? [...fewer.clauses, fog] : fewer.clauses;
}

function temperatureOf(hours: readonly Hour[], now: { date: string; hour: number }): SummaryTemperature | undefined {
  const daytime = now.hour >= SUMMARY_HIGH_FROM && now.hour < SUMMARY_LOW_FROM;
  const inPeriod = daytime
    ? hours.filter((h) => h.date === now.date && h.hour < SUMMARY_HIGH_HOURS_UNTIL)
    : hours.filter((h) => beforeLowEnds(h, now));
  const temperatures = inPeriod.flatMap((h) => (h.point.temperature === undefined ? [] : [h.point.temperature]));
  if (temperatures.length === 0) return undefined;
  return daytime
    ? { kind: "high", celsius: Math.max(...temperatures) }
    : { kind: "low", celsius: Math.min(...temperatures) };
}

function beforeLowEnds(h: Hour, now: { date: string; hour: number }): boolean {
  const endDate = now.hour < SUMMARY_LOW_HOURS_UNTIL ? now.date : nextDate(now.date);
  return h.date < endDate || (h.date === endDate && h.hour < SUMMARY_LOW_HOURS_UNTIL);
}

function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 24 * HOUR_MS).toISOString().slice(0, 10);
}

function dayTemperatureOf(temperatures: readonly number[]): SummaryTemperature | undefined {
  if (temperatures.length === 0) return undefined;
  return { kind: "range", highCelsius: Math.max(...temperatures), lowCelsius: Math.min(...temperatures) };
}

function summarize(ctx: Context, span: SummarySpan, temperature: SummaryTemperature | undefined): SummaryDescription {
  const clauses = weatherClauses(ctx);
  const wind = windClause(ctx.hours);
  if (wind) clauses.push(wind);
  const description: SummaryDescription = { span, clauses };
  if (temperature) description.temperature = temperature;
  return description;
}

export function selectNext24Hours<T extends HourlyPoint>(points: readonly T[], now: Date): T[] {
  const nowMs = now.getTime();
  const toMs = nowMs + SUMMARY_HOURS * HOUR_MS;
  return points
    .map((point) => ({ point, ms: Date.parse(point.time) }))
    .filter(({ ms }) => ms + HOUR_MS > nowMs && ms < toMs)
    .sort((a, b) => a.ms - b.ms)
    .slice(0, SUMMARY_HOURS)
    .map(({ point }) => point);
}

export function describeForecast(
  hourly: readonly HourlyPoint[],
  now: Date,
  timeZone: string,
): SummaryDescription | undefined {
  const nowMs = now.getTime();
  const selected = selectNext24Hours(hourly, now);
  const hours: Hour[] = selected.map((point) => {
    const ms = Date.parse(point.time);
    return { point, ms, ...local(ms, timeZone) };
  });
  const coveredMs = hours.length === 0 ? 0 : hours.at(-1)!.ms + HOUR_MS - nowMs;
  if (coveredMs < SUMMARY_MIN_HOURS * HOUR_MS) return undefined;

  const spanMs = hours.at(-1)!.ms + HOUR_MS - hours[0]!.ms;
  const isFullWindow =
    coveredMs >= SUMMARY_HOURS * HOUR_MS || (hours.length >= SUMMARY_HOURS && spanMs >= SUMMARY_HOURS * HOUR_MS);

  const nowLocal = local(nowMs, timeZone);
  return summarize(
    { hours, nowMs, today: nowLocal, timeZone, fullDay: false },
    isFullWindow ? "next-24-hours" : "remaining",
    temperatureOf(hours, nowLocal),
  );
}

export function describeDayForecast(
  intervals: readonly ForecastInterval[],
  date: string,
  timeZone: string,
): SummaryDescription | undefined {
  const byMs = new Map<number, { hour: Hour; durationHours: number; temperature?: number }>();
  for (const interval of intervals) {
    if (interval.durationHours > SUMMARY_MAX_INTERVAL_HOURS) continue;
    const startMs = Date.parse(interval.time);
    for (let offset = 0; offset < interval.durationHours; offset += 1) {
      const ms = startMs + offset * HOUR_MS;
      const localTime = local(ms, timeZone);
      if (localTime.date !== date) continue;
      const existing = byMs.get(ms);
      if (existing && existing.durationHours <= interval.durationHours) continue;
      const entry: { hour: Hour; durationHours: number; temperature?: number } = {
        hour: { point: interval, ms, ...localTime },
        durationHours: interval.durationHours,
      };
      if (offset === 0 && interval.temperature !== undefined) entry.temperature = interval.temperature;
      byMs.set(ms, entry);
    }
  }
  const entries = [...byMs.values()].sort((a, b) => a.hour.ms - b.hour.ms);
  if (entries.length < SUMMARY_MIN_HOURS) return undefined;

  const hours = entries.map((entry) => entry.hour);
  const temperatures = entries.flatMap((entry) => (entry.temperature === undefined ? [] : [entry.temperature]));
  return summarize(
    { hours, nowMs: hours[0]!.ms, today: { date, hour: hours[0]!.hour }, timeZone, fullDay: true },
    "day",
    dayTemperatureOf(temperatures),
  );
}
