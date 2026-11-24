import type { CacheEntry, ForecastCache } from "./cache.ts";

const CACHE_ORIGIN = "https://cache.vindy.internal/forecast/";

export interface CacheApi {
  match(request: string): Promise<Response | undefined>;
  put(request: string, response: Response): Promise<void>;
  delete(request: string): Promise<boolean>;
}

export interface CloudflareCacheOptions {
  cache?: CacheApi;
  now?: () => Date;
}

interface CacheStorageLike {
  default?: CacheApi;
}

function cacheUrl(key: string): string {
  return `${CACHE_ORIGIN}${encodeURIComponent(key)}`;
}

function isCacheEntry(value: unknown): value is CacheEntry {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.expiresAt !== "string" || typeof record.retainUntil !== "string") return false;
  if (record.lastModified !== undefined && typeof record.lastModified !== "string") return false;
  if (typeof record.value !== "object" || record.value === null) return false;
  const forecast = record.value as Record<string, unknown>;
  if (!Array.isArray(forecast.intervals)) return false;
  return !Number.isNaN(Date.parse(record.expiresAt)) && !Number.isNaN(Date.parse(record.retainUntil));
}

function remainingRetentionSeconds(retainUntil: string, now: () => Date): number {
  const remainingMs = Date.parse(retainUntil) - now().getTime();
  if (Number.isNaN(remainingMs)) return 0;
  return Math.max(0, Math.floor(remainingMs / 1000));
}

function resolveCacheApi(injected?: CacheApi): CacheApi | undefined {
  if (injected) return injected;
  const storage = (globalThis as { caches?: CacheStorageLike }).caches;
  return storage?.default;
}

export function createCloudflareCache(options: CloudflareCacheOptions = {}): ForecastCache {
  const now = options.now ?? (() => new Date());

  return {
    async get(key) {
      try {
        const api = resolveCacheApi(options.cache);
        if (!api) return undefined;
        const url = cacheUrl(key);
        const response = await api.match(url);
        if (!response) return undefined;
        const parsed: unknown = await response.json();
        if (!isCacheEntry(parsed)) return undefined;
        if (now().getTime() >= Date.parse(parsed.retainUntil)) {
          try {
            await api.delete(url);
          } catch {}
          return undefined;
        }
        return parsed;
      } catch {
        return undefined;
      }
    },

    async put(key, entry) {
      try {
        const api = resolveCacheApi(options.cache);
        if (!api) return;
        const maxAge = remainingRetentionSeconds(entry.retainUntil, now);
        const response = new Response(JSON.stringify(entry), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${maxAge}`,
          },
        });
        await api.put(cacheUrl(key), response);
      } catch {}
    },

    async delete(key) {
      try {
        const api = resolveCacheApi(options.cache);
        if (!api) return;
        await api.delete(cacheUrl(key));
      } catch {}
    },
  };
}
