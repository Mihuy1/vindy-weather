import { OutOfCoverageError, SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, PlaceRef, SourceAdapter, SourceForecast } from "../types.ts";
import { NWS_ATTRIBUTION } from "./attribution.ts";
import { parseNwsForecast } from "./parse.ts";

const POINTS_ENDPOINT = "https://api.weather.gov/points";
const COVERED_COUNTRIES = new Set(["US", "PR", "VI", "GU", "AS", "MP"]);
const TIMEOUT_MS = 10_000;
const MAX_EXPIRY_MS = 60 * 60 * 1000;
const POINT_CACHE_MS = 24 * 60 * 60 * 1000;

export function nwsPointsUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  return `${POINTS_ENDPOINT}/${lat},${lon}`;
}

export function nwsPointCacheKey(coordinates: Coordinates): string {
  const rounded = roundCoordinates(coordinates);
  return `nws:point:${rounded.lat.toFixed(4)},${rounded.lon.toFixed(4)}`;
}

function withSiUnits(hourlyUrl: string): string {
  const url = new URL(hourlyUrl);
  url.searchParams.set("units", "si");
  return url.toString();
}

function isInvalidPoint(status: number, body: string): boolean {
  if (status !== 404) return false;
  try {
    const parsed = JSON.parse(body) as { type?: unknown };
    if (typeof parsed.type === "string" && parsed.type.includes("InvalidPoint")) {
      return true;
    }
  } catch {}
  return body.includes("InvalidPoint");
}

function expiryFromHeaders(fetchedAt: Date, expiresHeader: string | null, cacheControl: string | null): Date {
  const maxExpiry = fetchedAt.getTime() + MAX_EXPIRY_MS;
  if (expiresHeader) {
    const parsed = Date.parse(expiresHeader);
    if (!Number.isNaN(parsed)) {
      return new Date(Math.min(parsed, maxExpiry));
    }
  }
  const match = cacheControl?.match(/(?:^|[,\s])max-age=(\d+)/i);
  if (match) {
    return new Date(Math.min(fetchedAt.getTime() + Number(match[1]) * 1000, maxExpiry));
  }
  return new Date(maxExpiry);
}

async function resolveHourlyUrl(coordinates: Coordinates, ctx: FetchContext, fetchedAt: Date): Promise<string> {
  const cacheKey = nwsPointCacheKey(coordinates);
  const cached = await ctx.lookupCache?.get(cacheKey);
  if (cached) {
    return cached;
  }

  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(nwsPointsUrl(coordinates), {
      headers: {
        "User-Agent": ctx.userAgent,
        Accept: "application/geo+json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("nws", "NWS isn't responding", { cause });
  }

  if (isInvalidPoint(status, body)) {
    throw new OutOfCoverageError("nws");
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("nws", `NWS answered with HTTP ${status}`);
  }

  let forecastHourly: string | undefined;
  try {
    const parsed = JSON.parse(body) as { properties?: { forecastHourly?: unknown } };
    if (typeof parsed.properties?.forecastHourly === "string" && parsed.properties.forecastHourly.length > 0) {
      forecastHourly = parsed.properties.forecastHourly;
    }
  } catch (cause) {
    throw new SourceUnavailableError("nws", "NWS's point response couldn't be parsed", { cause });
  }

  if (!forecastHourly) {
    throw new SourceUnavailableError("nws", "NWS's point response had no forecastHourly URL");
  }

  await ctx.lookupCache?.put(cacheKey, forecastHourly, new Date(fetchedAt.getTime() + POINT_CACHE_MS));
  return forecastHourly;
}

async function fetchNwsForecast(
  coordinates: Coordinates,
  ctx: FetchContext,
  previous?: SourceForecast,
): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  const forecastHourly = await resolveHourlyUrl(rounded, ctx, fetchedAt);

  const headers: Record<string, string> = {
    "User-Agent": ctx.userAgent,
    Accept: "application/geo+json",
  };
  if (previous?.lastModified) {
    headers["If-Modified-Since"] = previous.lastModified;
  }

  let status: number;
  let expiresHeader: string | null;
  let cacheControl: string | null;
  let lastModifiedHeader: string | null;
  let body: string;
  try {
    const response = await ctx.fetch(withSiUnits(forecastHourly), {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    expiresHeader = response.headers.get("Expires");
    cacheControl = response.headers.get("Cache-Control");
    lastModifiedHeader = response.headers.get("Last-Modified");
    body = status === 304 ? "" : await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("nws", "NWS isn't responding", { cause });
  }

  const expiresAt = expiryFromHeaders(fetchedAt, expiresHeader, cacheControl);

  if (status === 304) {
    if (!previous) {
      throw new SourceUnavailableError("nws", "NWS answered with HTTP 304 without a cached forecast");
    }
    const lastModified = lastModifiedHeader ?? previous.lastModified;
    const refreshed: SourceForecast = {
      ...previous,
      fetchedAt: fetchedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    if (lastModified !== undefined) {
      refreshed.lastModified = lastModified;
    }
    return refreshed;
  }

  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("nws", `NWS answered with HTTP ${status}`);
  }

  try {
    const times =
      lastModifiedHeader !== null
        ? { fetchedAt, expiresAt, lastModified: lastModifiedHeader }
        : { fetchedAt, expiresAt };
    return parseNwsForecast(body, rounded, times);
  } catch (cause) {
    throw new SourceUnavailableError("nws", "NWS's response couldn't be parsed", { cause });
  }
}

export const nws: SourceAdapter = {
  id: "nws",
  kind: "official",
  attribution: NWS_ATTRIBUTION,
  covers: (place: PlaceRef) => COVERED_COUNTRIES.has(place.country.toUpperCase()),
  fetchForecast: fetchNwsForecast,
};
