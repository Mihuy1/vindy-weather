import type {
  Condition,
  SummaryChance,
  SummaryClause,
  SummaryDayPart,
  SummaryDayPartTime,
  SummaryDescription,
  SummaryFog,
  SummaryFollowingSky,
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
import type { SummaryRenderer, SummaryRenderContext } from "./renderer.ts";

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

const WIND_BANDS: Readonly<Record<SummaryWindBand, { plain: string; gusting: (gust: string) => string }>> = {
  windy: { plain: "windy", gusting: (gust) => `windy, gusts up to ${gust}` },
  "strong-winds": { plain: "strong winds", gusting: (gust) => `strong winds, gusts up to ${gust}` },
};

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dayPart(table: typeof DURING, time: SummaryDayPartTime): string {
  return table[time.part][time.tomorrow ? 1 : 0];
}

function sameDayPart(a: SummaryTime, b: SummaryTime): boolean {
  return a.kind === "day-part" && b.kind === "day-part" && a.part === b.part && a.tomorrow === b.tomorrow;
}

function rest(description: SummaryDescription): string {
  return description.span === "next-24-hours" ? "for the next 24 hours" : "for now";
}

function when(
  { start, end }: { start?: SummaryTime; end?: SummaryTime },
  description: SummaryDescription,
  context: SummaryRenderContext,
): string {
  if (!start && !end) return rest(description);
  if (!start) return until(end!, context);
  if (end && sameDayPart(start, end)) return dayPart(DURING, start as SummaryDayPartTime);
  const from = start.kind === "clock" ? `from ${clock(start, context)}` : dayPart(FROM, start);
  return end ? `${from} ${until(end, context)}` : from;
}

function clock(time: SummaryClockTime, context: SummaryRenderContext): string {
  return `around ${context.clockHour(time.time)}`;
}

function until(time: SummaryTime, context: SummaryRenderContext): string {
  return time.kind === "clock" ? `until ${clock(time, context)}` : dayPart(INTO, time);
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
  const chance = clause.before && clause.condition === "thundershowers" ? WITH_CHANCE_WORDS : CHANCE_WORDS;
  const what = `${chance[clause.chance]}${CONDITION_NAMES[clause.condition]}${onAndOff(clause)}`;
  return [
    ...(clause.before ? [leadingSky(clause.before)] : []),
    `${what} ${when(clause, description, context)}`,
    ...(clause.again ? [`again${onAndOff(clause.again)} ${when(clause.again, description, context)}`] : []),
    ...(clause.thunder ? [thunder(clause.thunder, description, context)] : []),
    ...(clause.then ? [followingSky(clause.then)] : []),
  ].join(", ");
}

function precipitationChange(
  clause: SummaryPrecipitationChange,
  description: SummaryDescription,
  context: SummaryRenderContext,
): string {
  const { from, to } = clause;
  const start = clause.start ? ` ${clause.start.kind === "clock" ? `from ${clock(clause.start, context)}` : dayPart(FROM, clause.start)}` : "";
  const at = clause.at.kind === "clock" ? clock(clause.at, context) : dayPart(DURING, clause.at);
  const end = clause.end && !sameDayPart(clause.at, clause.end) ? ` ${until(clause.end, context)}` : "";
  const first = `${CHANCE_WORDS[from.chance]}${CONDITION_NAMES[from.condition]}${onAndOff(from)}${start}`;
  const second = `${TURNING_TO_CHANCE_WORDS[to.chance]}${to.onAndOff ? "on-and-off " : ""}${CONDITION_NAMES[to.condition]}`;
  const change = `${first} turning to ${second} ${at}${end}`;
  return clause.thunder ? `${change}, ${thunder(clause.thunder, description, context)}` : change;
}

function steadySky(clause: SummarySteadySky, description: SummaryDescription): string {
  return `${SKY_NAMES[clause.sky]} ${rest(description)}`;
}

function leadingSky({ sky, during, through }: SummaryLeadingSky): string {
  if (!during) return SKY_NAMES[sky];
  if (!through) return `${SKY_NAMES[sky]} ${dayPart(DURING, during)}`;
  const second = through.tomorrow === during.tomorrow ? AND_DURING[through.part] : dayPart(DURING, through);
  return `${SKY_NAMES[sky]} ${dayPart(DURING, during)} and ${second}`;
}

function followingSky(then: SummaryFollowingSky): string {
  return then.during ? `then ${SKY_NAMES[then.sky]} ${dayPart(DURING, then.during)}` : `then ${SKY_NAMES[then.sky]}`;
}

function skyChange(clause: SummarySkyChange, context: SummaryRenderContext): string {
  const sky = SKY_NAMES[clause.sky];
  const then = SKY_NAMES[clause.then];
  const { from, during } = clause;
  if (from.kind === "clock") {
    const clock = `around ${context.clockHour(from.time)}`;
    return during ? `${sky} ${dayPart(DURING, during)}, ${then} from ${clock}` : `${sky} until ${clock}, then ${then}`;
  }
  return during
    ? `${sky} ${dayPart(DURING, during)}, ${then} ${dayPart(FROM_THE, from)}`
    : `${sky}, then ${then} ${dayPart(FROM, from)}`;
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
      return skyChange(item, context);
    case "fog":
      return fog(item, description, context);
    case "wind":
      return wind(item, context);
  }
}

export const renderEnglish: SummaryRenderer = (description, context) => {
  const sentences = description.clauses.map((item) => `${capitalise(clause(item, description, context))}.`);
  if (description.temperature) {
    const { kind, celsius } = description.temperature;
    sentences.push(`${kind === "high" ? "High" : "Low"} ${context.degrees(celsius)}.`);
  }
  return sentences.join(" ");
};
