import { searchOpenMeteoPlaces, type FetchContext, type PlaceSearchResponse } from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

export function searchCacheKey(normalizedQuery: string): string {
  return `search:${normalizedQuery.toLowerCase()}`;
}

function isPlaceSearchResponse(value: unknown): value is PlaceSearchResponse {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { results?: unknown; attribution?: unknown };
  return Array.isArray(record.results) && typeof record.attribution === "object" && record.attribution !== null;
}

async function fetchAndStore(
  cache: ForecastCache,
  normalizedQuery: string,
  key: string,
  ctx: FetchContext,
): Promise<PlaceSearchResponse> {
  const fetched = await searchOpenMeteoPlaces(normalizedQuery, ctx);
  const response: PlaceSearchResponse = {
    results: fetched.results,
    attribution: fetched.attribution,
  };
  const entry: CacheEntry<PlaceSearchResponse> = {
    value: response,
    expiresAt: fetched.expiresAt,
    retainUntil: fetched.expiresAt,
  };
  await cache.put(key, entry);
  return response;
}

export function createSearchFetcher(cache: ForecastCache) {
  const inFlight = new Map<string, Promise<PlaceSearchResponse>>();

  return async function getSearch(normalizedQuery: string, ctx: FetchContext): Promise<PlaceSearchResponse> {
    const key = searchCacheKey(normalizedQuery);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) {
      return pendingBeforeLookup;
    }

    const rawExisting = await cache.get(key);
    const existing =
      rawExisting && isPlaceSearchResponse(rawExisting.value)
        ? (rawExisting as CacheEntry<PlaceSearchResponse>)
        : undefined;
    if (existing && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return existing.value;
    }

    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }

    const request = fetchAndStore(cache, normalizedQuery, key, ctx);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
