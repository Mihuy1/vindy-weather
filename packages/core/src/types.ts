import type { Condition } from "./conditions.ts";

export type SourceId = "fmi" | "smhi" | "metno" | "nws" | "openmeteo";

export type SourceKind = "official" | "aggregator";

export interface Coordinates {
  lat: number;
  lon: number;
}

/** What coverage is checked against: a place's country (ISO 3166-1 alpha-2) and coordinates. */
export interface PlaceRef {
  country: string;
  coordinates: Coordinates;
}

export interface FetchContext {
  fetch: typeof fetch;
  userAgent: string;
  /** The clock: the time the forecast is requested from and fetched at. */
  now: () => Date;
}

export interface Attribution {
  text: string;
  url: string;
}

/**
 * One hour in the common format. Metric units, UTC ISO times.
 * Every field except time and condition is optional: absent when the source doesn't provide it.
 */
export interface HourlyPoint {
  time: string; // UTC ISO, start of the hour
  condition: Condition;
  isDaylight?: boolean;
  temperature?: number; // °C
  feelsLike?: number; // °C
  windSpeed?: number; // m/s
  windGust?: number; // m/s
  windDirection?: number; // degrees, direction the wind comes from
  precipitation?: number; // mm in this hour
  precipitationProbability?: number; // %
  humidity?: number; // %
  pressure?: number; // hPa
  cloudCover?: number; // %
}

export interface DailyPoint {
  date: string; // YYYY-MM-DD in the place's time zone
  condition: Condition;
  temperatureMin?: number; // °C
  temperatureMax?: number; // °C
  precipitation?: number; // mm, total for the day
}

/** What an adapter returns: every forecast hour, independent of time zone (so it can be cached by source and coordinates). */
export interface SourceForecast {
  source: SourceId;
  coordinates: Coordinates; // rounded to 4 decimals
  hours: HourlyPoint[]; // every forecast hour, in order
  attribution: Attribution;
  fetchedAt: string; // UTC ISO
  expiresAt: string; // UTC ISO
}

/** The forecast in the common format, as the route returns it. */
export interface Forecast {
  source: SourceId;
  coordinates: Coordinates;
  timeZone: string; // IANA
  current: HourlyPoint;
  hourly: HourlyPoint[]; // the next 48 hours, starting with the current hour
  daily: DailyPoint[]; // today (the whole local day, past hours included) and every later forecast day
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}

export interface SourceAdapter {
  id: SourceId;
  kind: SourceKind;
  attribution: Attribution;
  covers(place: PlaceRef): boolean;
  /** Throws OutOfCoverageError or SourceUnavailableError, never anything HTTP-specific. */
  fetchForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast>;
}
