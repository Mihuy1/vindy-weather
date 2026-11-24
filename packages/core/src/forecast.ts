import { dailyFromHourly, localDate } from "./daily.ts";
import type { Forecast, ForecastInterval, HourlyPoint, SourceForecast } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;
const HOURLY_LENGTH = 48;

function toHourlyPoint({ durationHours: _durationHours, ...point }: ForecastInterval): HourlyPoint {
  return point;
}

export function buildForecast(source: SourceForecast, timeZone: string, now: Date): Forecast {
  const oneHourIntervals = source.intervals.filter((interval) => interval.durationHours === 1);
  const nowMs = now.getTime();
  const start = oneHourIntervals.findIndex((interval) => Date.parse(interval.time) + HOUR_MS > nowMs);
  if (start === -1) {
    throw new Error(`${source.source} forecast has no one-hour intervals at or after ${now.toISOString()}`);
  }
  const hourly = oneHourIntervals.slice(start, start + HOURLY_LENGTH).map(toHourlyPoint);
  const today = localDate(now, timeZone);
  return {
    source: source.source,
    coordinates: source.coordinates,
    timeZone,
    current: hourly[0]!,
    hourly,
    daily: dailyFromHourly(source.intervals, timeZone, today),
    attribution: source.attribution,
    fetchedAt: source.fetchedAt,
    expiresAt: source.expiresAt,
  };
}
