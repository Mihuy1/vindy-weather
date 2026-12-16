import type {
  Condition,
  SummaryChance,
  SummaryClause,
  SummaryDayPart,
  SummaryDescription,
  SummaryPrecipitation,
  SummarySky,
  SummarySteadySky,
  SummaryTime,
} from "@vindy/core";
import type { SummaryRenderer, SummaryRenderContext } from "./renderer.ts";

/** Condition names mid-sentence, following the English condition names in docs/translations.md. */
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

/** Day parts as the time something happens in: "rain this evening". */
const DURING: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["this morning", "tomorrow morning"],
  afternoon: ["this afternoon", "tomorrow afternoon"],
  evening: ["this evening", "tomorrow evening"],
  overnight: ["overnight", "overnight"],
};

/** Day parts as the time something starts: "rain from this evening". */
const FROM: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["from this morning", "from tomorrow morning"],
  afternoon: ["from this afternoon", "from tomorrow afternoon"],
  evening: ["from this evening", "from tomorrow evening"],
  overnight: ["from late tonight", "from late tonight"],
};

/** Day parts as the time something stops in: "snow into the evening". */
const INTO: Readonly<Record<SummaryDayPart, readonly [today: string, tomorrow: string]>> = {
  morning: ["into the morning", "into tomorrow morning"],
  afternoon: ["into the afternoon", "into tomorrow afternoon"],
  evening: ["into the evening", "into tomorrow evening"],
  overnight: ["into the night", "into the night"],
};

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dayPart(table: typeof DURING, time: Extract<SummaryTime, { kind: "day-part" }>): string {
  return table[time.part][time.tomorrow ? 1 : 0];
}

function sameDayPart(a: SummaryTime, b: SummaryTime): boolean {
  return a.kind === "day-part" && b.kind === "day-part" && a.part === b.part && a.tomorrow === b.tomorrow;
}

function rest(description: SummaryDescription): string {
  return description.span === "next-24-hours" ? "for the next 24 hours" : "for now";
}

function precipitation(clause: SummaryPrecipitation, description: SummaryDescription, context: SummaryRenderContext) {
  const what = `${CHANCE_WORDS[clause.chance]}${CONDITION_NAMES[clause.condition]}`;
  const clock = (time: Extract<SummaryTime, { kind: "clock" }>) => `around ${context.clockHour(time.time)}`;
  const { start, end } = clause;

  if (!start && !end) return `${what} ${rest(description)}`;
  if (!start) return `${what} ${end!.kind === "clock" ? `until ${clock(end!)}` : dayPart(INTO, end!)}`;
  if (end && sameDayPart(start, end)) return `${what} ${dayPart(DURING, start as Extract<SummaryTime, { kind: "day-part" }>)}`;

  const from = start.kind === "clock" ? `from ${clock(start)}` : dayPart(FROM, start);
  if (!end) return `${what} ${from}`;
  const to = end.kind === "clock" ? `until ${clock(end)}` : dayPart(INTO, end);
  return `${what} ${from} ${to}`;
}

function steadySky(clause: SummarySteadySky, description: SummaryDescription): string {
  return `${SKY_NAMES[clause.sky]} ${rest(description)}`;
}

function clause(item: SummaryClause, description: SummaryDescription, context: SummaryRenderContext): string {
  switch (item.kind) {
    case "precipitation":
      return precipitation(item, description, context);
    case "steady-sky":
      return steadySky(item, description);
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
