import { fetchOpenMeteoPlace, type FetchContext, type PlaceLookupResponse, type UiLanguage } from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

type CachedPlace = { found: true; place: PlaceLookupResponse } | { found: false };

export const PLACE_CACHE_VERSION = 2;

export function placeCacheKey(
  id: string,
  language: UiLanguage = "en",
  version: number = PLACE_CACHE_VERSION,
): string {
  return `place:v${version}:${language}:${id}`;
}

function isCachedPlace(value: unknown): value is CachedPlace {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { found?: unknown; place?: unknown };
  if (record.found === false) return true;
  return record.found === true && typeof record.place === "object" && record.place !== null;
}

async function fetchAndStore(
  cache: ForecastCache,
  id: string,
  language: UiLanguage,
  key: string,
  ctx: FetchContext,
): Promise<PlaceLookupResponse | null> {
  const fetched = await fetchOpenMeteoPlace(id, ctx, language);
  const place: PlaceLookupResponse | null =
    fetched.place === null ? null : { ...fetched.place, attribution: fetched.attribution };
  const value: CachedPlace = place === null ? { found: false } : { found: true, place };
  const entry: CacheEntry<CachedPlace> = {
    value,
    expiresAt: fetched.expiresAt,
    retainUntil: fetched.expiresAt,
  };
  await cache.put(key, entry);
  return place;
}

export function createPlaceFetcher(cache: ForecastCache) {
  const inFlight = new Map<string, Promise<PlaceLookupResponse | null>>();

  return async function getPlace(
    id: string,
    language: UiLanguage,
    ctx: FetchContext,
  ): Promise<PlaceLookupResponse | null> {
    const key = placeCacheKey(id, language);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) {
      return pendingBeforeLookup;
    }

    const rawExisting = await cache.get(key);
    const existing =
      rawExisting && isCachedPlace(rawExisting.value) ? (rawExisting as CacheEntry<CachedPlace>) : undefined;
    if (existing && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return existing.value.found ? existing.value.place : null;
    }

    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }

    const request = fetchAndStore(cache, id, language, key, ctx);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
