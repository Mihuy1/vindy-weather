import { isDaylight } from "../daylight.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, ForecastInterval, SourceForecast } from "../types.ts";
import { NWS_ATTRIBUTION } from "./attribution.ts";
import { mapNwsIcon } from "./iconCode.ts";

interface NwsQuantitativeValue {
  value?: unknown;
}

interface NwsPeriod {
  startTime?: unknown;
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
  return Object.hasOwn(COMPASS_DEGREES, trimmed) ? COMPASS_DEGREES[trimmed] : undefined;
}

export function parseNwsForecast(
  body: string,
  coordinates: Coordinates,
  times: NwsForecastTimes,
): SourceForecast {
  const parsed = JSON.parse(body) as NwsHourlyResponse;
  const periods = parsed?.properties?.periods;
  if (!Array.isArray(periods) || periods.length === 0) {
    throw new Error("NWS response has no periods");
  }

  const rounded = roundCoordinates(coordinates);
  const intervals: ForecastInterval[] = [];

  for (let i = 0; i < periods.length; i++) {
    const period = periods[i] as NwsPeriod | null | undefined;
    if (!period || typeof period !== "object") {
      throw new Error(`NWS period ${i} is invalid`);
    }
    if (typeof period.startTime !== "string") {
      throw new Error(`NWS period ${i} has no startTime`);
    }
    const timeMs = Date.parse(period.startTime);
    if (Number.isNaN(timeMs)) {
      throw new Error(`NWS period ${i} has a garbled startTime: ${period.startTime}`);
    }
    if (typeof period.icon !== "string" || period.icon.length === 0) {
      throw new Error(`NWS period ${i} has no icon`);
    }

    const shortForecast = typeof period.shortForecast === "string" ? period.shortForecast : undefined;
    const condition = mapNwsIcon(period.icon, shortForecast);
    const startDate = new Date(timeMs);

    const interval: ForecastInterval = {
      time: startDate.toISOString(),
      durationHours: 1,
      condition,
      isDaylight: isDaylight(rounded, startDate),
    };

    const rawTemp = finiteNumber(period.temperature);
    if (rawTemp !== undefined) {
      interval.temperature = period.temperatureUnit === "F" ? Math.round(((rawTemp - 32) * 5) / 9 * 100) / 100 : rawTemp;
    }

    const windSpeed = parseWindSpeed(period.windSpeed);
    if (windSpeed !== undefined) interval.windSpeed = windSpeed;

    const windDirection = parseWindDirection(period.windDirection);
    if (windDirection !== undefined) interval.windDirection = windDirection;

    const pop = finiteNumber(period.probabilityOfPrecipitation?.value);
    if (pop !== undefined) interval.precipitationProbability = pop;

    const humidity = finiteNumber(period.relativeHumidity?.value);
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
