import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, ForecastInterval, HourlyPoint, SourceForecast } from "../types.ts";
import { OPEN_METEO_ATTRIBUTION } from "./attribution.ts";
import { mapWmoCode } from "./wmo.ts";

const NUMERIC_FIELDS = {
  temperature_2m: "temperature",
  apparent_temperature: "feelsLike",
  wind_speed_10m: "windSpeed",
  wind_gusts_10m: "windGust",
  wind_direction_10m: "windDirection",
  precipitation: "precipitation",
  precipitation_probability: "precipitationProbability",
  relative_humidity_2m: "humidity",
  pressure_msl: "pressure",
  cloud_cover: "cloudCover",
} as const satisfies Record<string, keyof HourlyPoint>;

type OpenMeteoNumericParameter = keyof typeof NUMERIC_FIELDS;
type NumericField = (typeof NUMERIC_FIELDS)[OpenMeteoNumericParameter];
type OpenMeteoParameter = "weather_code" | "is_day" | OpenMeteoNumericParameter;

export const OPEN_METEO_PARAMETERS: readonly OpenMeteoParameter[] = [
  "weather_code",
  ...(Object.keys(NUMERIC_FIELDS) as OpenMeteoNumericParameter[]),
  "is_day",
];

const NUMERIC_ENTRIES = Object.entries(NUMERIC_FIELDS) as [OpenMeteoNumericParameter, NumericField][];

export interface OpenMeteoForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readColumn(hourly: Record<string, unknown>, name: string, expectedLength: number): unknown[] {
  const column = hourly[name];
  if (!Array.isArray(column)) {
    throw new Error(`Open-Meteo response has no hourly.${name} array`);
  }
  if (column.length !== expectedLength) {
    throw new Error(`Open-Meteo response has ${column.length} values for hourly.${name}, expected ${expectedLength}`);
  }
  return column;
}

function readOptionalColumn(hourly: Record<string, unknown>, name: string, expectedLength: number): unknown[] | undefined {
  const column = hourly[name];
  if (column === undefined) return undefined;
  if (!Array.isArray(column)) {
    throw new Error(`Open-Meteo response has invalid hourly.${name}`);
  }
  if (column.length !== expectedLength) {
    throw new Error(`Open-Meteo response has ${column.length} values for hourly.${name}, expected ${expectedLength}`);
  }
  return column;
}

function readOptionalNumber(value: unknown, field: string): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Open-Meteo response has invalid ${field}: ${String(value)}`);
  }
  return value;
}

function readOptionalDaylight(value: unknown): boolean | undefined {
  if (value === null || value === undefined) return undefined;
  if (value === 1) return true;
  if (value === 0) return false;
  throw new Error(`Open-Meteo response has invalid is_day: ${String(value)}`);
}

export function parseOpenMeteoForecast(
  json: string,
  coordinates: Coordinates,
  times: OpenMeteoForecastTimes,
): SourceForecast {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed) || !isRecord(parsed.hourly)) {
    throw new Error("Open-Meteo response has no hourly object");
  }
  const { hourly } = parsed;
  if (!Array.isArray(hourly.time) || hourly.time.length === 0) {
    throw new Error("Open-Meteo response has no hourly.time array");
  }
  const hourCount = hourly.time.length;
  const weatherCodes = readColumn(hourly, "weather_code", hourCount);
  const isDayColumn = readOptionalColumn(hourly, "is_day", hourCount);
  const numericColumns: [unknown[], NumericField][] = [];
  for (const [param, field] of NUMERIC_ENTRIES) {
    const column = readOptionalColumn(hourly, param, hourCount);
    if (column !== undefined) numericColumns.push([column, field]);
  }

  const intervals: ForecastInterval[] = [];
  let endOfForecast: number | undefined;
  for (let i = 0; i < hourCount; i++) {
    const code = weatherCodes[i];
    if (code === null || code === undefined) {
      let anyDataPresent = false;
      for (const [column] of numericColumns) {
        if (column[i] !== null && column[i] !== undefined) {
          anyDataPresent = true;
          break;
        }
      }
      if (!anyDataPresent || intervals.length > 0) {
        if (intervals.length > 0) endOfForecast ??= i;
        continue;
      }
      throw new Error(`Open-Meteo response has no weather_code at index ${i}`);
    }
    if (endOfForecast !== undefined) {
      throw new Error("Open-Meteo response has a null hour inside the forecast");
    }
    if (typeof code !== "number") {
      throw new Error(`Open-Meteo response has invalid weather_code: ${String(code)}`);
    }

    const unixTime = hourly.time[i];
    if (typeof unixTime !== "number" || !Number.isFinite(unixTime)) {
      throw new Error(`Open-Meteo response has invalid time at index ${i}`);
    }

    const interval: ForecastInterval = {
      time: new Date(unixTime * 1000).toISOString(),
      durationHours: 1,
      condition: mapWmoCode(code),
    };
    if (isDayColumn !== undefined) {
      const daylight = readOptionalDaylight(isDayColumn[i]);
      if (daylight !== undefined) interval.isDaylight = daylight;
    }
    for (const [column, field] of numericColumns) {
      const value = readOptionalNumber(column[i], field);
      if (value !== undefined) interval[field] = value;
    }
    intervals.push(interval);
  }

  if (intervals.length === 0) {
    throw new Error("Open-Meteo response has no forecast intervals");
  }

  return {
    source: "openmeteo",
    coordinates: roundCoordinates(coordinates),
    intervals,
    attribution: OPEN_METEO_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}
