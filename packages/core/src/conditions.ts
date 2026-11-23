/**
 * Vindy Weather's conditions, ordered from least to most severe.
 * Based on FMI SmartSymbol and the Meteocons icon set. Extend only when a source needs a condition that's missing,
 * and insert it at its place in the severity order.
 * Day and night are not separate conditions: each hour carries an isDaylight flag.
 */
export const CONDITIONS = [
  "clear",
  "mostly-clear",
  "partly-cloudy",
  "mostly-cloudy",
  "overcast",
  "fog",
  "drizzle",
  "light-rain-showers",
  "light-rain",
  "rain-showers",
  "rain",
  "heavy-rain-showers",
  "heavy-rain",
  "freezing-drizzle",
  "freezing-rain",
  "light-sleet-showers",
  "light-sleet",
  "sleet-showers",
  "sleet",
  "heavy-sleet-showers",
  "heavy-sleet",
  "light-snow-showers",
  "light-snow",
  "snow-showers",
  "snow",
  "heavy-snow-showers",
  "heavy-snow",
  "hail-showers",
  "thundershowers",
] as const;

export type Condition = (typeof CONDITIONS)[number];

const SEVERITY = new Map<Condition, number>(CONDITIONS.map((c, i) => [c, i]));

/** Higher is more severe. */
export function severity(condition: Condition): number {
  return SEVERITY.get(condition)!;
}

export function isCondition(value: string): value is Condition {
  return SEVERITY.has(value as Condition);
}
