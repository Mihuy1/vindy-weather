import { dailyFromHourly } from "./daily.ts";
import type { Forecast, SourceForecast } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;
const HOURLY_LENGTH = 48;

/** YYYY-MM-DD in the time zone. */
function localDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/**
 * Turns an adapter's forecast into the common format for a place's time zone at the time `now`.
 * The current hour is the hour containing `now` (or the first hour, if `now` is before it).
 * The hourly forecast starts at the current hour. The daily forecast starts with today in the place's time zone and
 * uses all of today's hours, including past ones, so today's row covers the whole day. Earlier days are dropped.
 * Throws an Error if no hour ends after `now`: a source forecast that is entirely in the past is a bug.
 */
export function buildForecast(source: SourceForecast, timeZone: string, now: Date): Forecast {
  const nowMs = now.getTime();
  // The first hour that hasn't ended yet. Hours are in order, so this is the hour containing now,
  // or the first hour if now is before the forecast starts.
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
