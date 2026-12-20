import {
  BOUNDARY_FORMAT_VERSION,
  roundCoordinates,
  type Coordinates,
  type FetchContext,
  type SourceWarnings,
  type UiLanguage,
  type WarningsAdapter,
} from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

export const WARNINGS_CACHE_VERSION = 2;

export function warningsCacheKey(
  adapter: WarningsAdapter,
  coordinates: Coordinates,
  language: UiLanguage = "en",
  version: number = WARNINGS_CACHE_VERSION,
): string {
  if (adapter.kind === "feed") {
    const feed = `warnings:v${version}:${adapter.cacheKey ?? adapter.id}`;
    if (!adapter.boundaries) return feed;
    const { id, version: datasetVersion } = adapter.boundaries;
    return `${feed}:regions:${BOUNDARY_FORMAT_VERSION}:${id}:${datasetVersion}`;
  }
  const rounded = roundCoordinates(coordinates);
  const point = `${rounded.lat.toFixed(4)},${rounded.lon.toFixed(4)}`;
  const lang = adapter.requestLanguage?.(language);
  return lang ? `warnings:${adapter.id}:${lang}:${point}` : `warnings:${adapter.id}:${point}`;
}

function forSource(result: SourceWarnings, source: WarningsAdapter["id"]): SourceWarnings {
  return result.source === source ? result : { ...result, source };
}

function isWarningPolygon(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const polygon = value as { outer?: unknown; holes?: unknown };
  return Array.isArray(polygon.outer) && (polygon.holes === undefined || Array.isArray(polygon.holes));
}

function isSourceWarnings(value: unknown): value is SourceWarnings {
  if (typeof value !== "object" || value === null) return false;
  const warnings = (value as { warnings?: unknown }).warnings;
  if (!Array.isArray(warnings)) return false;
  return warnings.every((warning) => {
    if (typeof warning !== "object" || warning === null) return false;
    const polygons = (warning as { polygons?: unknown }).polygons;
    return polygons === undefined || (Array.isArray(polygons) && polygons.every(isWarningPolygon));
  });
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

export function createWarningsFetcher(cache: ForecastCache, version: number = WARNINGS_CACHE_VERSION) {
  const inFlight = new Map<string, Promise<SourceWarnings>>();

  return async function getWarnings(
    adapter: WarningsAdapter,
    coordinates: Coordinates,
    ctx: FetchContext,
    language: UiLanguage = "en",
  ): Promise<SourceWarnings> {
    const key = warningsCacheKey(adapter, coordinates, language, version);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) return forSource(await pendingBeforeLookup, adapter.id);

    const existing = await cache.get(key);
    if (existing && isSourceWarnings(existing.value) && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return forSource((existing as CacheEntry<SourceWarnings>).value, adapter.id);
    }

    const pending = inFlight.get(key);
    if (pending) return forSource(await pending, adapter.id);

    const request = fetchAndStore(cache, adapter, coordinates, language, key, ctx);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
