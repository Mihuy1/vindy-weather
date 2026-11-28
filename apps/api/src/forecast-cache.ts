import {
  roundCoordinates,
  type Coordinates,
  type FetchContext,
  type SourceAdapter,
  type SourceForecast,
  type SourceId,
} from "@vindy/core";
import { retainUntilFromExpiry, type CacheEntry, type ForecastCache } from "./cache.ts";

export const FORECAST_CACHE_VERSION = 1;

export function forecastCacheKey(
  source: SourceId,
  coordinates: Coordinates,
  version: number = FORECAST_CACHE_VERSION,
): string {
  const rounded = roundCoordinates(coordinates);
  return `v${version}:${source}:${rounded.lat.toFixed(4)},${rounded.lon.toFixed(4)}`;
}

function isSourceForecast(value: unknown): value is SourceForecast {
  if (typeof value !== "object" || value === null) return false;
  return Array.isArray((value as { intervals?: unknown }).intervals);
}

function previousFromEntry(entry: CacheEntry<SourceForecast>): SourceForecast {
  if (entry.value.lastModified !== undefined || entry.lastModified === undefined) {
    return entry.value;
  }
  return { ...entry.value, lastModified: entry.lastModified };
}

async function fetchAndStore(
  cache: ForecastCache,
  adapter: SourceAdapter,
  coordinates: Coordinates,
  key: string,
  ctx: FetchContext,
  previous?: SourceForecast,
): Promise<SourceForecast> {
  const forecast = await adapter.fetchForecast(coordinates, ctx, previous);
  const entry: CacheEntry = {
    value: forecast,
    expiresAt: forecast.expiresAt,
    retainUntil: retainUntilFromExpiry(forecast.expiresAt),
  };
  if (forecast.lastModified !== undefined) {
    entry.lastModified = forecast.lastModified;
  }
  await cache.put(key, entry);
  return forecast;
}

export function createForecastFetcher(cache: ForecastCache, version: number = FORECAST_CACHE_VERSION) {
  const inFlight = new Map<string, Promise<SourceForecast>>();

  return async function getForecast(
    adapter: SourceAdapter,
    coordinates: Coordinates,
    ctx: FetchContext,
  ): Promise<SourceForecast> {
    const rounded = roundCoordinates(coordinates);
    const key = forecastCacheKey(adapter.id, rounded, version);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) {
      return pendingBeforeLookup;
    }

    const rawExisting = await cache.get(key);
    const existing =
      rawExisting && isSourceForecast(rawExisting.value)
        ? (rawExisting as CacheEntry<SourceForecast>)
        : undefined;
    if (existing && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return existing.value;
    }

    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }

    const previous =
      existing && ctx.now().getTime() < Date.parse(existing.retainUntil)
        ? previousFromEntry(existing)
        : undefined;
    const request = fetchAndStore(cache, adapter, rounded, key, ctx, previous);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
