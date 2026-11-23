/**
 * Vindy Weather's conditions, ordered from least to most severe: intensity first (light < moderate < heavy), then
 * type at the same intensity (rain < sleet < snow, because snow affects travel most), with the hazards (hail, ice,
 * thunder) on top. The order only breaks ties for the daily condition.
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

/** Higher is more severe. */
export function severity(condition: Condition): number {
  return SEVERITY.get(condition)!;
}

export function isCondition(value: string): value is Condition {
  return SEVERITY.has(value as Condition);
}
