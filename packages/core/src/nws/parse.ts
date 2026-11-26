import { isDaylight } from "../daylight.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, ForecastInterval, SourceForecast } from "../types.ts";
import { NWS_ATTRIBUTION } from "./attribution.ts";
import { mapNwsIcon } from "./iconCode.ts";

interface NwsQuantitativeValue {
  value?: unknown;
}

interface NwsHourlyEntry {
  startTime?: unknown;
  endTime?: unknown;
  temperature?: unknown;
  temperatureUnit?: unknown;
  probabilityOfPrecipitation?: NwsQuantitativeValue | null;
  relativeHumidity?: NwsQuantitativeValue | null;
  windSpeed?: unknown;
  windDirection?: unknown;
  icon?: unknown;
  shortForecast?: unknown;
}

interface NwsHourlyResponse {
  properties?: {
    periods?: unknown;
  };
}

export interface NwsForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
  lastModified?: string;
}

const HOUR_MS = 60 * 60 * 1000;

const COMPASS_DEGREES: Readonly<Record<string, number>> = {
  N: 0,
  NNE: 22.5,
  NE: 45,
  ENE: 67.5,
  E: 90,
  ESE: 112.5,
  SE: 135,
  SSE: 157.5,
  S: 180,
  SSW: 202.5,
  SW: 225,
  WSW: 247.5,
  W: 270,
  WNW: 292.5,
  NW: 315,
  NNW: 337.5,
};

const WIND_SPEED_RE = /^(\d+(?:\.\d+)?)(?:\s+to\s+(\d+(?:\.\d+)?))?\s*(km\/h|mph)$/i;

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseWindSpeed(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  const match = WIND_SPEED_RE.exec(trimmed);
  if (!match) {
    throw new Error(`Unrecognized NWS windSpeed: ${value}`);
  }
  const low = Number(match[1]);
  const high = match[2] !== undefined ? Number(match[2]) : low;
  const avg = (low + high) / 2;
  const unit = match[3]!.toLowerCase();
  const ms = unit === "km/h" ? avg / 3.6 : avg * 0.44704;
  return Math.round(ms * 100) / 100;
}

function parseWindDirection(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toUpperCase();
  if (trimmed.length === 0) return undefined;
  if (!Object.hasOwn(COMPASS_DEGREES, trimmed)) {
    throw new Error(`Unrecognized NWS windDirection: ${value}`);
  }
  return COMPASS_DEGREES[trimmed];
}

export function parseNwsForecast(
  body: string,
  coordinates: Coordinates,
  times: NwsForecastTimes,
): SourceForecast {
  const parsed = JSON.parse(body) as NwsHourlyResponse;
  const entries = parsed?.properties?.periods;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("NWS response has no hourly entries");
  }

  const rounded = roundCoordinates(coordinates);
  const intervals: ForecastInterval[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as NwsHourlyEntry | null | undefined;
    if (!entry || typeof entry !== "object") {
      throw new Error(`NWS hourly entry ${i} is invalid`);
    }
    if (typeof entry.startTime !== "string") {
      throw new Error(`NWS hourly entry ${i} has no startTime`);
    }
    const timeMs = Date.parse(entry.startTime);
    if (Number.isNaN(timeMs)) {
      throw new Error(`NWS hourly entry ${i} has a garbled startTime: ${entry.startTime}`);
    }
    if (entry.endTime !== undefined && entry.endTime !== null) {
      const endMs = typeof entry.endTime === "string" ? Date.parse(entry.endTime) : Number.NaN;
      if (endMs - timeMs !== HOUR_MS) {
        throw new Error(`NWS hourly entry ${i} is not one hour long: ${String(entry.startTime)} to ${String(entry.endTime)}`);
      }
    }
    if (typeof entry.icon !== "string" || entry.icon.length === 0) {
      throw new Error(`NWS hourly entry ${i} has no icon`);
    }

    const shortForecast = typeof entry.shortForecast === "string" ? entry.shortForecast : undefined;
    const condition = mapNwsIcon(entry.icon, shortForecast);
    const startDate = new Date(timeMs);

    const interval: ForecastInterval = {
      time: startDate.toISOString(),
      durationHours: 1,
      condition,
      isDaylight: isDaylight(rounded, startDate),
    };

    const rawTemp = finiteNumber(entry.temperature);
    if (rawTemp !== undefined) {
      interval.temperature = entry.temperatureUnit === "F" ? Math.round(((rawTemp - 32) * 5) / 9 * 100) / 100 : rawTemp;
    }

    const windSpeed = parseWindSpeed(entry.windSpeed);
    if (windSpeed !== undefined) interval.windSpeed = windSpeed;

    const windDirection = parseWindDirection(entry.windDirection);
    if (windDirection !== undefined) interval.windDirection = windDirection;

    const precipitationChance = finiteNumber(entry.probabilityOfPrecipitation?.value);
    if (precipitationChance !== undefined) interval.precipitationChance = precipitationChance;

    const humidity = finiteNumber(entry.relativeHumidity?.value);
    if (humidity !== undefined) interval.humidity = humidity;

    intervals.push(interval);
  }

  const forecast: SourceForecast = {
    source: "nws",
    coordinates: rounded,
    intervals,
    attribution: NWS_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
  if (times.lastModified !== undefined) {
    forecast.lastModified = times.lastModified;
  }
  return forecast;
}
