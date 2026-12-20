import {
  reverseGeocodeNominatim,
  roundCoordinates,
  type Coordinates,
  type FetchContext,
  type ReverseGeocodeResponse,
  type UiLanguage,
} from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

export const REVERSE_CACHE_VERSION = 2;
export const REVERSE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type CachedReverse = { found: true; place: ReverseGeocodeResponse } | { found: false };

export function reverseCacheKey(coordinates: Coordinates, language: UiLanguage = "en"): string {
  const rounded = roundCoordinates(coordinates, 3);
  return `reverse:v${REVERSE_CACHE_VERSION}:${language}:${rounded.lat},${rounded.lon}`;
}

function isCachedReverse(value: unknown): value is CachedReverse {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { found?: unknown; place?: unknown };
  if (record.found === false) return true;
  return record.found === true && typeof record.place === "object" && record.place !== null;
}

async function fetchAndStore(
  cache: ForecastCache,
  baseUrl: string,
  coordinates: Coordinates,
  language: UiLanguage,
  key: string,
  ctx: FetchContext,
): Promise<ReverseGeocodeResponse | null> {
  const place = await reverseGeocodeNominatim(baseUrl, coordinates, ctx, language);
  const expiresAt = new Date(ctx.now().getTime() + REVERSE_CACHE_TTL_MS).toISOString();
  const value: CachedReverse = place === null ? { found: false } : { found: true, place };
  const entry: CacheEntry<CachedReverse> = {
    value,
    expiresAt,
    retainUntil: expiresAt,
  };
  await cache.put(key, entry);
  return place;
}

export function createReverseFetcher(cache: ForecastCache) {
  const inFlight = new Map<string, Promise<ReverseGeocodeResponse | null>>();

  return async function getReverse(
    baseUrl: string,
    coordinates: Coordinates,
    language: UiLanguage,
    ctx: FetchContext,
  ): Promise<ReverseGeocodeResponse | null> {
    const key = reverseCacheKey(coordinates, language);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) {
      return pendingBeforeLookup;
    }

    const rawExisting = await cache.get(key);
    const existing =
      rawExisting && isCachedReverse(rawExisting.value)
        ? (rawExisting as CacheEntry<CachedReverse>)
        : undefined;
    if (existing && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return existing.value.found ? existing.value.place : null;
    }

    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }

    const request = fetchAndStore(cache, baseUrl, coordinates, language, key, ctx);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
