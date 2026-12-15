export const CONDITIONS = [
  "clear",
  "mostly-clear",
  "partly-cloudy",
  "mostly-cloudy",
  "overcast",
  "haze",
  "fog",
  "dust",
  "smoke",
  "drizzle",
  "light-rain-showers",
  "light-rain",
  "light-sleet-showers",
  "light-sleet",
  "light-snow-showers",
  "light-snow",
  "rain-showers",
  "rain",
  "sleet-showers",
  "sleet",
  "snow-showers",
  "snow",
  "heavy-rain-showers",
  "heavy-rain",
  "heavy-sleet-showers",
  "heavy-sleet",
  "heavy-snow-showers",
  "heavy-snow",
  "hail-showers",
  "freezing-drizzle",
  "freezing-rain",
  "thundershowers",
] as const;

export type Condition = (typeof CONDITIONS)[number];

const SEVERITY = new Map<Condition, number>(CONDITIONS.map((c, i) => [c, i]));

export function severity(condition: Condition): number {
  return SEVERITY.get(condition)!;
}

export function isCondition(value: string): value is Condition {
  return SEVERITY.has(value as Condition);
}

const LAST_DRY_SEVERITY = severity("smoke");

export function isPrecipitationCondition(condition: Condition): boolean {
  return severity(condition) > LAST_DRY_SEVERITY;
}
