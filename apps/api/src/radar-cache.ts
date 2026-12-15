import type { FetchContext, RadarAdapter, RadarSourceId, SourceRadar } from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

export function radarCacheKey(source: RadarSourceId): string {
  return `radar:${source}`;
}

function isSourceRadar(value: unknown): value is SourceRadar {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { frames?: unknown; expiresAt?: unknown };
  return Array.isArray(record.frames) && typeof record.expiresAt === "string";
}

async function fetchAndStore(
  cache: ForecastCache,
  adapter: RadarAdapter,
  key: string,
  ctx: FetchContext,
): Promise<SourceRadar> {
  const radar = await adapter.fetchRadar(ctx);
  await cache.put(key, { value: radar, expiresAt: radar.expiresAt, retainUntil: radar.expiresAt });
  return radar;
}

export function createRadarFetcher(cache: ForecastCache) {
  const inFlight = new Map<string, Promise<SourceRadar>>();

  return async function getRadar(adapter: RadarAdapter, ctx: FetchContext): Promise<SourceRadar> {
    const key = radarCacheKey(adapter.id);
    const pendingBeforeLookup = inFlight.get(key);
    if (pendingBeforeLookup) return pendingBeforeLookup;

    const existing = await cache.get(key);
    if (existing && isSourceRadar(existing.value) && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
      return (existing as CacheEntry<SourceRadar>).value;
    }

    const pending = inFlight.get(key);
    if (pending) return pending;

    const request = fetchAndStore(cache, adapter, key, ctx);
    inFlight.set(key, request);
    try {
      return await request;
    } finally {
      inFlight.delete(key);
    }
  };
}
