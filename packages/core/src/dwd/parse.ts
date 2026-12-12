import { isDaylight } from "../daylight.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, ForecastInterval, HourlyPoint, SourceForecast } from "../types.ts";
import { DWD_ATTRIBUTION } from "./attribution.ts";
import { mapBrightSkyIcon } from "./icon.ts";

const HOUR_MS = 60 * 60 * 1000;
const KELVIN_OFFSET = 273.15;
const PASCALS_PER_HECTOPASCAL = 100;
const FORECAST = "forecast";

const AS_SENT = [
  ["wind_speed", "windSpeed"],
  ["wind_gust_speed", "windGust"],
  ["wind_direction", "windDirection"],
  ["precipitation", "precipitation"],
  ["precipitation_probability", "precipitationChance"],
  ["relative_humidity", "humidity"],
  ["cloud_cover", "cloudCover"],
] as const satisfies readonly (readonly [string, keyof HourlyPoint])[];

const IN_KELVIN = [
  ["temperature", "temperature"],
  ["dew_point", "dewPoint"],
] as const satisfies readonly (readonly [string, keyof HourlyPoint])[];

export interface BrightSkyForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}

function optionalNumber(record: Record<string, unknown>, key: string, index: number): number | undefined {
  const value = record[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Bright Sky record ${index} has a garbled ${key}`);
  }
  return value;
}

export function parseBrightSkySources(body: string, now: Date): number | undefined {
  const parsed: unknown = JSON.parse(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.sources)) {
    throw new Error("Bright Sky's sources response has no sources list");
  }
  let nearest: { id: number; distance: number } | undefined;
  for (const source of parsed.sources) {
    if (!isRecord(source)) throw new Error("Bright Sky's sources response has an invalid source");
    if (source.observation_type !== FORECAST) continue;
    const { id, distance, last_record: lastRecord } = source;
    if (typeof id !== "number" || !Number.isInteger(id)) {
      throw new Error("Bright Sky's sources response has a forecast source without an id");
    }
    if (typeof distance !== "number" || !Number.isFinite(distance)) {
      throw new Error(`Bright Sky's forecast source ${id} has no distance`);
    }
    const lastRecordMs = typeof lastRecord === "string" ? Date.parse(lastRecord) : Number.NaN;
    if (!Number.isFinite(lastRecordMs)) throw new Error(`Bright Sky's forecast source ${id} has no last_record`);
    if (lastRecordMs <= now.getTime()) continue;
    if (!nearest || distance < nearest.distance) nearest = { id, distance };
  }
  return nearest?.id;
}

function forecastSourceIds(sources: unknown): Set<number> {
  if (!Array.isArray(sources)) throw new Error("Bright Sky's weather response has no sources list");
  const ids = new Set<number>();
  for (const source of sources) {
    if (isRecord(source) && source.observation_type === FORECAST && typeof source.id === "number") {
      ids.add(source.id);
    }
  }
  return ids;
}

export function parseBrightSkyForecast(
  body: string,
  coordinates: Coordinates,
  times: BrightSkyForecastTimes,
): SourceForecast {
  const parsed: unknown = JSON.parse(body);
  if (!isRecord(parsed) || !Array.isArray(parsed.weather)) {
    throw new Error("Bright Sky's weather response has no weather list");
  }
  const forecastIds = forecastSourceIds(parsed.sources);
  const rounded = roundCoordinates(coordinates);
  const intervals: ForecastInterval[] = [];
  let previousEndMs = Number.NEGATIVE_INFINITY;

  parsed.weather.forEach((entry: unknown, index: number) => {
    if (!isRecord(entry)) throw new Error(`Bright Sky record ${index} is invalid`);
    if (typeof entry.source_id !== "number" || !forecastIds.has(entry.source_id)) return;

    if (typeof entry.timestamp !== "string") throw new Error(`Bright Sky record ${index} has no timestamp`);
    const endMs = Date.parse(entry.timestamp);
    if (!Number.isFinite(endMs)) throw new Error(`Bright Sky record ${index} has a garbled timestamp`);
    if (endMs <= previousEndMs) throw new Error(`Bright Sky record ${index} is out of order`);
    previousEndMs = endMs;

    if (typeof entry.icon !== "string") throw new Error(`Bright Sky record ${index} has no icon`);
    const cloudCover = optionalNumber(entry, "cloud_cover", index);
    const start = new Date(endMs - HOUR_MS);
    const interval: ForecastInterval = {
      time: start.toISOString(),
      durationHours: 1,
      condition: mapBrightSkyIcon(entry.icon, cloudCover),
      isDaylight: isDaylight(rounded, start),
    };

    for (const [key, field] of AS_SENT) {
      const value = optionalNumber(entry, key, index);
      if (value !== undefined) interval[field] = value;
    }
    for (const [key, field] of IN_KELVIN) {
      const value = optionalNumber(entry, key, index);
      if (value !== undefined) interval[field] = round2(value - KELVIN_OFFSET);
    }
    const pressure = optionalNumber(entry, "pressure_msl", index);
    if (pressure !== undefined) interval.pressure = round2(pressure / PASCALS_PER_HECTOPASCAL);

    intervals.push(interval);
  });

  if (intervals.length === 0) throw new Error("Bright Sky's weather response has no forecast records");

  return {
    source: "dwd",
    coordinates: rounded,
    intervals,
    attribution: DWD_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}
