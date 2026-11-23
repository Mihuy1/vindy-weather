import { dailyFromHourly, localDate } from "./daily.ts";
import type { Forecast, SourceForecast } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;
const HOURLY_LENGTH = 48;

export function buildForecast(source: SourceForecast, timeZone: string, now: Date): Forecast {
  const nowMs = now.getTime();
  const start = source.hours.findIndex((h) => Date.parse(h.time) + HOUR_MS > nowMs);
  if (start === -1) {
    throw new Error(`${source.source} forecast has no hours at or after ${now.toISOString()}`);
  }
  const remaining = source.hours.slice(start);
  const today = localDate(now, timeZone);
  return {
    source: source.source,
    coordinates: source.coordinates,
    timeZone,
    current: remaining[0]!,
    hourly: remaining.slice(0, HOURLY_LENGTH),
    daily: dailyFromHourly(source.hours, timeZone).filter((day) => day.date >= today),
    attribution: source.attribution,
    fetchedAt: source.fetchedAt,
    expiresAt: source.expiresAt,
  };
}
