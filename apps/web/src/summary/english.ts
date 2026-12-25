import type {
  Condition,
  SummaryChance,
  SummaryClause,
  SummaryDayPart,
  SummaryDayPartTime,
  SummaryDescription,
  SummaryFirstSky,
  SummaryFog,
  SummaryFollowingSky,
  SummaryLaterSky,
  SummaryLeadingSky,
  SummaryPrecipitation,
  SummaryPrecipitationChange,
  SummarySky,
  SummarySkyChange,
  SummarySteadySky,
  SummaryThunder,
  SummaryTime,
  SummaryWind,
  SummaryWindBand,
} from "@vindy/core";
import type { SummaryRenderer, SummaryRenderContext, SummaryWindowLabels } from "./renderer.ts";

type SummaryClockTime = Extract<SummaryTime, { kind: "clock" }>;

const CONDITION_NAMES: Readonly<Record<Condition, string>> = {
  clear: "clear",
  "mostly-clear": "mostly clear",
  "partly-cloudy": "partly cloudy",
  "mostly-cloudy": "mostly cloudy",
  overcast: "overcast",
  haze: "haze",
  fog: "fog",
  dust: "dust",
  smoke: "smoke",
  drizzle: "drizzle",
  "light-rain-showers": "light rain showers",
  "light-rain": "light rain",
  "light-sleet-showers": "light sleet showers",
  "light-sleet": "light sleet",
  "light-snow-showers": "light snow showers",
  "light-snow": "light snow",
  "rain-showers": "rain showers",
  rain: "rain",
  "sleet-showers": "sleet showers",
  sleet: "sleet",
  "snow-showers": "snow showers",
  snow: "snow",
  "heavy-rain-showers": "heavy rain showers",
  "heavy-rain": "heavy rain",
  "heavy-sleet-showers": "heavy sleet showers",
  "heavy-sleet": "heavy sleet",
  "heavy-snow-showers": "heavy snow showers",
  "heavy-snow": "heavy snow",
  "hail-showers": "hail showers",
  "freezing-drizzle": "freezing drizzle",
  "freezing-rain": "freezing rain",
  thundershowers: "thundershowers",
};

const SKY_NAMES: Readonly<Record<SummarySky, string>> = {
  sunny: "sunny",
  clear: "clear",
  "partly-cloudy": "partly cloudy",
  cloudy: "cloudy",
  haze: "hazy",
  fog: "foggy",
  dust: "dusty",
  smoke: "smoky",
};

const CHANCE_WORDS: Readonly<Record<SummaryChance, string>> = {
  "slight-chance": "slight chance of ",
  chance: "chance of ",
  plain: "",
};

const WITH_CHANCE_WORDS: Readonly<Record<SummaryChance, string>> = {
  "slight-chance": "with a slight chance of ",
  chance: "with a chance of ",
  plain: "with ",
};

const TURNING_TO_CHANCE_WORDS: Readonly<Record<SummaryChance, string>> = {
  "slight-chance": "a slight chance of ",
  chance: "a chance of ",
  plain: "",
};

const DURING: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["this morning", "tomorrow morning"],
  afternoon: ["this afternoon", "tomorrow afternoon"],
  evening: ["this evening", "tomorrow evening"],
  overnight: ["overnight", "late tonight"],
};

const AND_DURING: Readonly<Record<SummaryDayPart, string>> = {
  morning: "morning",
  afternoon: "afternoon",
  evening: "evening",
  overnight: "overnight",
};

const FROM: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["from this morning", "from tomorrow morning"],
  afternoon: ["from this afternoon", "from tomorrow afternoon"],
  evening: ["from this evening", "from tomorrow evening"],
  overnight: ["from late tonight", "from late tonight"],
};

const INTO: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["into the morning", "into tomorrow morning"],
  afternoon: ["into the afternoon", "into tomorrow afternoon"],
  evening: ["into the evening", "into tomorrow evening"],
  overnight: ["through the night", "through the night"],
};

const FROM_THE: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["from the morning", "from tomorrow morning"],
  afternoon: ["from the afternoon", "from tomorrow afternoon"],
  evening: ["from the evening", "from tomorrow evening"],
  overnight: ["from late tonight", "from late tonight"],
};

const DURING_DAY: Readonly<Record<SummaryDayPart, string>> = {
  morning: "in the morning",
  afternoon: "in the afternoon",
  evening: "in the evening",
  overnight: "overnight",
};

const FROM_DAY: Readonly<Record<SummaryDayPart, string>> = {
  morning: "from the morning",
  afternoon: "from the afternoon",
  evening: "from the evening",
  overnight: "overnight",
};

const INTO_DAY: Readonly<Record<SummaryDayPart, string>> = {
  morning: "into the morning",
  afternoon: "into the afternoon",
  evening: "into the evening",
  overnight: "through the night",
};

export const ENGLISH_SUMMARY_LABELS: SummaryWindowLabels = {
  next24Hours: "Next 24 hours",
  tomorrow: (weekday) => `Tomorrow \u00b7 ${weekday}`,
  toTomorrow: "Tomorrow \u2192",
  toNext24Hours: "\u2190 Next 24 hours",
  switcherLabel: "Forecast window",
  next24HoursPage: "Next 24 hours",
  tomorrowPage: "Tomorrow",
  hourlyLabel: (window) => (window === "tomorrow" ? "Tomorrow hourly forecast" : "Next 24 hours hourly forecast"),
  hourlyTimeZone: (zone) => `${zone} time`,
  chartLabel: (window) =>
    `${window === "tomorrow" ? "Tomorrow" : "Next 24 hours"} forecast chart. Use the left and right arrow keys to read each hour.`,
};

const WIND_BANDS: Readonly<Record<SummaryWindBand, { plain: string; gusting: (gust: string) => string }>> = {
  windy: { plain: "windy", gusting: (gust) => `windy, gusts up to ${gust}` },
  "strong-winds": { plain: "strong winds", gusting: (gust) => `strong winds, gusts up to ${gust}` },
};

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dayPart(
  table: typeof DURING,
  dayTable: Readonly<Record<SummaryDayPart, string>>,
  time: SummaryDayPartTime,
  isDay: boolean,
): string {
  return isDay ? dayTable[time.part] : table[time.part][time.tomorrow ? 1 : 0];
}

function sameDayPart(a: SummaryTime, b: SummaryTime): boolean {
  return a.kind === "day-part" && b.kind === "day-part" && a.part === b.part && a.tomorrow === b.tomorrow;
}

function rest(description: SummaryDescription): string {
  if (description.span === "day") return "all day";
  return description.span === "next-24-hours" ? "for the next 24 hours" : "for now";
}

function when(
  { start, end }: { start?: SummaryTime; end?: SummaryTime },
  description: SummaryDescription,
  context: SummaryRenderContext,
): string {
  const isDay = description.span === "day";
  if (!start && !end) return rest(description);
  if (!start) return until(end!, isDay, context);
  if (end && sameDayPart(start, end)) return dayPart(DURING, DURING_DAY, start as SummaryDayPartTime, isDay);
  const from = start.kind === "clock" ? `from ${clock(start, context)}` : dayPart(FROM, FROM_DAY, start, isDay);
  return end ? `${from} ${until(end, isDay, context)}` : from;
}

function clock(time: SummaryClockTime, context: SummaryRenderContext): string {
  return `around ${context.clockHour(time.time)}`;
}

function until(time: SummaryTime, isDay: boolean, context: SummaryRenderContext): string {
  return time.kind === "clock" ? `until ${clock(time, context)}` : dayPart(INTO, INTO_DAY, time, isDay);
}

function onAndOff(side: { onAndOff?: boolean }): string {
  return side.onAndOff ? " on and off" : "";
}

function thunder(clause: SummaryThunder, description: SummaryDescription, context: SummaryRenderContext): string {
  const first = `${WITH_CHANCE_WORDS[clause.chance]}${CONDITION_NAMES.thundershowers} ${when(clause, description, context)}`;
  const { again } = clause;
  if (!again) return first;
  const later = again.chance === clause.chance ? "again" : `${TURNING_TO_CHANCE_WORDS[again.chance]}${CONDITION_NAMES.thundershowers}`;
  return `${first} and ${later} ${when(again, description, context)}`;
}

function precipitation(clause: SummaryPrecipitation, description: SummaryDescription, context: SummaryRenderContext) {
  const isDay = description.span === "day";
  const chance = clause.before && clause.condition === "thundershowers" ? WITH_CHANCE_WORDS : CHANCE_WORDS;
  const what = `${chance[clause.chance]}${CONDITION_NAMES[clause.condition]}${onAndOff(clause)}`;
  return [
    ...(clause.before ? [leadingSky(clause.before, isDay)] : []),
    `${what} ${when(clause, description, context)}`,
    ...(clause.again ? [`again${onAndOff(clause.again)} ${when(clause.again, description, context)}`] : []),
    ...(clause.thunder ? [thunder(clause.thunder, description, context)] : []),
    ...(clause.then ? [followingSky(clause.then, isDay)] : []),
  ].join(", ");
}

function precipitationChange(
  clause: SummaryPrecipitationChange,
  description: SummaryDescription,
  context: SummaryRenderContext,
): string {
  const isDay = description.span === "day";
  const { from, to } = clause;
  const start = clause.start
    ? ` ${clause.start.kind === "clock" ? `from ${clock(clause.start, context)}` : dayPart(FROM, FROM_DAY, clause.start, isDay)}`
    : "";
  const at = clause.at.kind === "clock" ? clock(clause.at, context) : dayPart(DURING, DURING_DAY, clause.at, isDay);
  const end = clause.end && !sameDayPart(clause.at, clause.end) ? ` ${until(clause.end, isDay, context)}` : "";
  const first = `${CHANCE_WORDS[from.chance]}${CONDITION_NAMES[from.condition]}${onAndOff(from)}${start}`;
  const second = `${TURNING_TO_CHANCE_WORDS[to.chance]}${to.onAndOff ? "on-and-off " : ""}${CONDITION_NAMES[to.condition]}`;
  const change = `${first} turning to ${second} ${at}${end}`;
  return clause.thunder ? `${change}, ${thunder(clause.thunder, description, context)}` : change;
}

function steadySky(clause: SummarySteadySky, description: SummaryDescription): string {
  return `${SKY_NAMES[clause.sky]} ${rest(description)}`;
}

function leadingSky({ sky, during, through }: SummaryLeadingSky, isDay: boolean): string {
  if (!during) return SKY_NAMES[sky];
  if (!through) return `${SKY_NAMES[sky]} ${dayPart(DURING, DURING_DAY, during, isDay)}`;
  const second =
    through.tomorrow === during.tomorrow ? AND_DURING[through.part] : dayPart(DURING, DURING_DAY, through, isDay);
  return `${SKY_NAMES[sky]} ${dayPart(DURING, DURING_DAY, during, isDay)} and ${second}`;
}

function followingSky(then: SummaryFollowingSky, isDay: boolean): string {
  return then.during
    ? `then ${SKY_NAMES[then.sky]} ${dayPart(DURING, DURING_DAY, then.during, isDay)}`
    : `then ${SKY_NAMES[then.sky]}`;
}

function skyChange(clause: SummarySkyChange, description: SummaryDescription, context: SummaryRenderContext): string {
  const isDay = description.span === "day";
  const [first, second, ...others] = clause.skies;
  return others.length === 0
    ? twoSkies(first, second, isDay, context)
    : severalSkies(first, [second, ...others], clause.more === true, isDay, context);
}

function severalSkies(
  first: SummaryFirstSky,
  later: readonly SummaryLaterSky[],
  more: boolean,
  isDay: boolean,
  context: SummaryRenderContext,
): string {
  const used = new Set([first.sky]);
  const parts = [first.during ? `${SKY_NAMES[first.sky]} ${dayPart(DURING, DURING_DAY, first.during, isDay)}` : SKY_NAMES[first.sky]];
  for (const [i, sky] of later.entries()) {
    const isLast = i === later.length - 1;
    const then = sky.repeatsDayPart || (isLast && !more);
    const again = used.has(sky.sky) ? " again" : "";
    const time = sky.repeatsDayPart ? "" : ` ${laterSkyTime(sky, isDay, context)}`;
    parts.push(`${then ? "then " : ""}${SKY_NAMES[sky.sky]}${again}${time}`);
    used.add(sky.sky);
  }
  if (more) parts.push("changing again later");
  return parts.join(", ");
}

function laterSkyTime({ from, during }: SummaryLaterSky, isDay: boolean, context: SummaryRenderContext): string {
  if (from.kind === "clock") return `from ${clock(from, context)}`;
  if (during) return dayPart(DURING, DURING_DAY, during, isDay);
  return isDay && from.part === "evening" ? DURING_DAY.evening : dayPart(FROM, FROM_DAY, from, isDay);
}

function twoSkies(
  first: SummaryFirstSky,
  second: SummaryLaterSky,
  isDay: boolean,
  context: SummaryRenderContext,
): string {
  const sky = SKY_NAMES[first.sky];
  const then = SKY_NAMES[second.sky];
  const { during } = first;
  const { from } = second;
  if (from.kind === "clock") {
    const clock = `around ${context.clockHour(from.time)}`;
    return during
      ? `${sky} ${dayPart(DURING, DURING_DAY, during, isDay)}, ${then} from ${clock}`
      : `${sky} until ${clock}, then ${then}`;
  }
  return during
    ? `${sky} ${dayPart(DURING, DURING_DAY, during, isDay)}, ${then} ${dayPart(FROM_THE, FROM_DAY, from, isDay)}`
    : `${sky}, then ${then} ${dayPart(FROM, FROM_DAY, from, isDay)}`;
}

function fog(clause: SummaryFog, description: SummaryDescription, context: SummaryRenderContext): string {
  const first = `fog ${clause.afterFoggySky ? "again " : ""}${when(clause, description, context)}`;
  return clause.again ? `${first} and again ${when(clause.again, description, context)}` : first;
}

function wind(clause: SummaryWind, context: SummaryRenderContext): string {
  const band = WIND_BANDS[clause.band];
  return clause.gust === undefined ? band.plain : band.gusting(context.windSpeed(clause.gust));
}

function clause(item: SummaryClause, description: SummaryDescription, context: SummaryRenderContext): string {
  switch (item.kind) {
    case "precipitation":
      return precipitation(item, description, context);
    case "precipitation-change":
      return precipitationChange(item, description, context);
    case "steady-sky":
      return steadySky(item, description);
    case "sky-change":
      return skyChange(item, description, context);
    case "fog":
      return fog(item, description, context);
    case "wind":
      return wind(item, context);
  }
}

export const renderEnglish: SummaryRenderer = (description, context, options) => {
  const sentences = description.clauses.map((item) => `${capitalise(clause(item, description, context))}.`);
  if (description.temperature && !options?.omitTemperature) {
    const temp = description.temperature;
    if (temp.kind === "range") {
      sentences.push(`High ${context.degrees(temp.highCelsius)}, low ${context.degrees(temp.lowCelsius)}.`);
    } else {
      sentences.push(`${temp.kind === "high" ? "High" : "Low"} ${context.degrees(temp.celsius)}.`);
    }
  }
  return sentences.join(" ");
};
