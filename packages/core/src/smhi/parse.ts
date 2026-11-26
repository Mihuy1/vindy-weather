import { isDaylight } from "../daylight.ts";
import { roundCoordinates } from "../etiquette.ts";
import type {
  Coordinates,
  ForecastInterval,
  HourlyPoint,
  IntervalDurationHours,
  SourceForecast,
} from "../types.ts";
import { SMHI_ATTRIBUTION } from "./attribution.ts";
import { mapWsymb2 } from "./wsymb2.ts";

const HOUR_MS = 60 * 60 * 1000;
const MISSING_VALUE = 9999;

const NUMERIC_FIELDS = [
  ["air_temperature", "temperature"],
  ["wind_speed", "windSpeed"],
  ["wind_speed_of_gust", "windGust"],
  ["wind_from_direction", "windDirection"],
  ["precipitation_amount_mean", "precipitation"],
  ["precipitation_amount_min", "precipitationMin"],
  ["precipitation_amount_max", "precipitationMax"],
  ["probability_of_precipitation", "precipitationChance"],
  ["relative_humidity", "humidity"],
  ["air_pressure_at_mean_sea_level", "pressure"],
] as const satisfies readonly (readonly [string, keyof HourlyPoint])[];

export interface SmhiForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

function isValidDuration(hours: number): hours is IntervalDurationHours {
  return hours === 1 || hours === 3 || hours === 6 || hours === 12;
}

function parseTimestamp(value: unknown, label: string): number {
  if (typeof value !== "string") throw new Error(`SMHI response has a missing or invalid ${label}`);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error(`SMHI response has a garbled ${label}: ${value}`);
  return ms;
}

function readOptionalNumber(data: Record<string, unknown>, key: string): number | undefined {
  const value = data[key];
  if (value === undefined || value === null || value === MISSING_VALUE) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`SMHI response has a garbled ${key} value`);
  }
  return value;
}

export function parseSmhiForecast(
  json: string,
  coordinates: Coordinates,
  times: SmhiForecastTimes,
): SourceForecast {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("SMHI response is not an object");
  }
  const timeSeries = (parsed as { timeSeries?: unknown }).timeSeries;
  if (!Array.isArray(timeSeries) || timeSeries.length === 0) {
    throw new Error("SMHI response has no timeSeries");
  }

  const rounded = roundCoordinates(coordinates);
  const intervals: ForecastInterval[] = [];
  let previousEndMs: number | undefined;

  for (const entry of timeSeries) {
    if (typeof entry !== "object" || entry === null) {
      throw new Error("SMHI response has an invalid timeSeries entry");
    }
    const record = entry as Record<string, unknown>;
    const endMs = parseTimestamp(record.time, "time");
    let startMs: number;
    if (record.intervalParametersStartTime !== undefined && record.intervalParametersStartTime !== null) {
      startMs = parseTimestamp(record.intervalParametersStartTime, "intervalParametersStartTime");
    } else if (previousEndMs !== undefined) {
      startMs = previousEndMs;
    } else {
      throw new Error("SMHI response has no intervalParametersStartTime on the first entry");
    }
    previousEndMs = endMs;

    const durationHours = (endMs - startMs) / HOUR_MS;
    if (!isValidDuration(durationHours)) {
      throw new Error(`SMHI response has an unsupported interval duration: ${durationHours}h`);
    }

    const rawData = record.data;
    if (typeof rawData !== "object" || rawData === null) {
      throw new Error("SMHI response entry has no data");
    }
    const data = rawData as Record<string, unknown>;
    const symbolCode = readOptionalNumber(data, "symbol_code");
    if (symbolCode === undefined) {
      throw new Error(`SMHI response has no symbol_code at ${record.time}`);
    }
    const condition = mapWsymb2(symbolCode);

    const startDate = new Date(startMs);
    const interval: ForecastInterval = {
      time: startDate.toISOString(),
      durationHours,
      condition,
      isDaylight: isDaylight(rounded, startDate),
    };

    for (const [smhiKey, field] of NUMERIC_FIELDS) {
      const value = readOptionalNumber(data, smhiKey);
      if (value !== undefined) interval[field] = value;
    }

    const cloudOktas = readOptionalNumber(data, "cloud_area_fraction");
    if (cloudOktas !== undefined) {
      interval.cloudCover = (cloudOktas * 100) / 8;
    }

    intervals.push(interval);
  }

  return {
    source: "smhi",
    coordinates: rounded,
    intervals,
    attribution: SMHI_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}
