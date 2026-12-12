import {
  roundCoordinates,
  type Coordinates,
  type FetchContext,
  type SourceWarnings,
  type UiLanguage,
  type WarningsAdapter,
} from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

export function warningsCacheKey(
  adapter: WarningsAdapter,
  coordinates: Coordinates,
  language: UiLanguage = "en",
): string {
  if (adapter.kind === "feed") return `warnings:${adapter.id}`;
  const rounded = roundCoordinates(coordinates);
  const point = `${rounded.lat.toFixed(4)},${rounded.lon.toFixed(4)}`;
  const lang = adapter.requestLanguage?.(language);
  return lang ? `warnings:${adapter.id}:${lang}:${point}` : `warnings:${adapter.id}:${point}`;
}

function isSourceWarnings(value: unknown): value is SourceWarnings {
  if (typeof value !== "object" || value === null) return false;
  return Array.isArray((value as { warnings?: unknown }).warnings);
}

async function fetchAndStore(
  cache: ForecastCache,
  adapter: WarningsAdapter,
  coordinates: Coordinates,
  language: UiLanguage,
  key: string,
  ctx: FetchContext,
): Promise<SourceWarnings> {
  const warnings =
    adapter.kind === "feed"
      ? await adapter.fetchWarnings(ctx)
      : await adapter.fetchWarnings(roundCoordinates(coordinates), ctx, language);
  await cache.put(key, { value: warnings, expiresAt: warnings.expiresAt, retainUntil: warnings.expiresAt });
  return warnings;
}

export function createWarningsFetcher(cache: ForecastCache) {
  const inFlight = new Map<string, Promise<SourceWarnings>>();

  return async function getWarnings(
    adapter: WarningsAdapter,
    coordinates: Coordinates,
    ctx: FetchContext,
    language: UiLanguage = "en",
  ): Promise<SourceWarnings> {
    const key = warningsCacheKey(adapter, coordinates, language);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) return pendingBeforeLookup;

    const existing = await cache.get(key);
    if (existing && isSourceWarnings(existing.value) && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return (existing as CacheEntry<SourceWarnings>).value;
    }

    const pending = inFlight.get(key);
    if (pending) return pending;

    const request = fetchAndStore(cache, adapter, coordinates, language, key, ctx);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
