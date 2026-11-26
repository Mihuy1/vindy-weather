import { isDaylight } from "../daylight.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, ForecastInterval, IntervalDurationHours, SourceForecast } from "../types.ts";
import { METNO_ATTRIBUTION } from "./attribution.ts";
import { mapMetnoSymbol } from "./symbolCode.ts";

interface MetnoInstantDetails {
  air_temperature?: unknown;
  apparent_air_temperature?: unknown;
  wind_speed?: unknown;
  wind_speed_of_gust?: unknown;
  wind_from_direction?: unknown;
  relative_humidity?: unknown;
  air_pressure_at_sea_level?: unknown;
  cloud_area_fraction?: unknown;
}

interface MetnoIntervalData {
  summary?: {
    symbol_code?: unknown;
  };
  details?: {
    precipitation_amount?: unknown;
    precipitation_amount_min?: unknown;
    precipitation_amount_max?: unknown;
    probability_of_precipitation?: unknown;
  };
}

interface MetnoTimeseriesEntry {
  time?: unknown;
  data?: {
    instant?: {
      details?: MetnoInstantDetails;
    };
    next_1_hours?: MetnoIntervalData;
    next_6_hours?: MetnoIntervalData;
  };
}

interface MetnoResponse {
  properties?: {
    timeseries?: unknown;
  };
}

export interface MetnoForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
  lastModified?: string;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function selectInterval(
  data: NonNullable<MetnoTimeseriesEntry["data"]>,
): { durationHours: IntervalDurationHours; symbolCode: string; details?: MetnoIntervalData["details"] } | undefined {
  const oneHourSymbol = data.next_1_hours?.summary?.symbol_code;
  if (typeof oneHourSymbol === "string" && oneHourSymbol.length > 0) {
    return {
      durationHours: 1,
      symbolCode: oneHourSymbol,
      details: data.next_1_hours?.details,
    };
  }
  const sixHourSymbol = data.next_6_hours?.summary?.symbol_code;
  if (typeof sixHourSymbol === "string" && sixHourSymbol.length > 0) {
    return {
      durationHours: 6,
      symbolCode: sixHourSymbol,
      details: data.next_6_hours?.details,
    };
  }
  return undefined;
}

export function parseMetnoForecast(
  body: string,
  coordinates: Coordinates,
  times: MetnoForecastTimes,
): SourceForecast {
  const parsed = JSON.parse(body) as MetnoResponse;
  const timeseries = parsed?.properties?.timeseries;
  if (!Array.isArray(timeseries) || timeseries.length === 0) {
    throw new Error("MET Norway response has no timeseries");
  }

  const rounded = roundCoordinates(coordinates);
  const intervals: ForecastInterval[] = [];
  let endOfForecast: number | undefined;
  for (let i = 0; i < timeseries.length; i++) {
    const entry = timeseries[i] as MetnoTimeseriesEntry | null | undefined;
    if (!entry || typeof entry !== "object") {
      throw new Error(`MET Norway timeseries entry ${i} is invalid`);
    }
    if (typeof entry.time !== "string") {
      throw new Error(`MET Norway timeseries entry ${i} has no time`);
    }
    const timeMs = Date.parse(entry.time);
    if (Number.isNaN(timeMs)) {
      throw new Error(`MET Norway timeseries entry ${i} has a garbled time: ${entry.time}`);
    }
    const data = entry.data;
    if (!data || typeof data !== "object") {
      throw new Error(`MET Norway timeseries entry ${i} has no data`);
    }

    const selected = selectInterval(data);
    if (!selected) {
      if (intervals.length > 0) {
        endOfForecast ??= i;
        continue;
      }
      throw new Error(`MET Norway timeseries entry ${i} at ${entry.time} has no forecast interval`);
    }
    if (endOfForecast !== undefined) {
      throw new Error(`MET Norway timeseries entry ${endOfForecast} has no forecast interval inside the forecast`);
    }

    const symbol = mapMetnoSymbol(selected.symbolCode);
    const start = new Date(timeMs);
    const interval: ForecastInterval = {
      time: start.toISOString(),
      durationHours: selected.durationHours,
      condition: symbol.condition,
      isDaylight: symbol.isDaylight ?? isDaylight(rounded, start),
    };

    const instant = data.instant?.details;
    if (instant) {
      const temperature = finiteNumber(instant.air_temperature);
      if (temperature !== undefined) interval.temperature = temperature;
      const feelsLike = finiteNumber(instant.apparent_air_temperature);
      if (feelsLike !== undefined) interval.feelsLike = feelsLike;
      const windSpeed = finiteNumber(instant.wind_speed);
      if (windSpeed !== undefined) interval.windSpeed = windSpeed;
      const windGust = finiteNumber(instant.wind_speed_of_gust);
      if (windGust !== undefined) interval.windGust = windGust;
      const windDirection = finiteNumber(instant.wind_from_direction);
      if (windDirection !== undefined) interval.windDirection = windDirection;
      const humidity = finiteNumber(instant.relative_humidity);
      if (humidity !== undefined) interval.humidity = humidity;
      const pressure = finiteNumber(instant.air_pressure_at_sea_level);
      if (pressure !== undefined) interval.pressure = pressure;
      const cloudCover = finiteNumber(instant.cloud_area_fraction);
      if (cloudCover !== undefined) interval.cloudCover = cloudCover;
    }

    const intervalDetails = selected.details;
    if (intervalDetails) {
      const precipitation = finiteNumber(intervalDetails.precipitation_amount);
      if (precipitation !== undefined) interval.precipitation = precipitation;
      const precipitationMin = finiteNumber(intervalDetails.precipitation_amount_min);
      if (precipitationMin !== undefined) interval.precipitationMin = precipitationMin;
      const precipitationMax = finiteNumber(intervalDetails.precipitation_amount_max);
      if (precipitationMax !== undefined) interval.precipitationMax = precipitationMax;
      const precipitationChance = finiteNumber(intervalDetails.probability_of_precipitation);
      if (precipitationChance !== undefined) interval.precipitationChance = precipitationChance;
    }

    intervals.push(interval);
  }

  if (intervals.length === 0) {
    throw new Error("MET Norway response has no forecast intervals");
  }

  const forecast: SourceForecast = {
    source: "metno",
    coordinates: rounded,
    intervals,
    attribution: METNO_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
  if (times.lastModified !== undefined) {
    forecast.lastModified = times.lastModified;
  }
  return forecast;
}
