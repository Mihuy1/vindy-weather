import type { LookupCache } from "@vindy/core";

export const RETENTION_MS = 24 * 60 * 60 * 1000;

export interface CacheEntry<T = unknown> {
  value: T;
  expiresAt: string;
  retainUntil: string;
  lastModified?: string;
}

export interface ForecastCache {
  get(key: string): Promise<CacheEntry | undefined>;
  put(key: string, entry: CacheEntry): Promise<void>;
  delete(key: string): Promise<void>;
}

export function retainUntilFromExpiry(expiresAt: string): string {
  return new Date(Date.parse(expiresAt) + RETENTION_MS).toISOString();
}

export function createLookupCache(cache: ForecastCache, now: () => Date): LookupCache {
  return {
    async get(key) {
      const entry = await cache.get(key);
      if (!entry || typeof entry.value !== "string") return undefined;
      if (now().getTime() >= Date.parse(entry.expiresAt)) return undefined;
      return entry.value;
    },
    async put(key, value, expiresAt) {
      const iso = expiresAt.toISOString();
      await cache.put(key, {
        value,
        expiresAt: iso,
        retainUntil: iso,
      });
    },
  };
}

export function createMemoryCache(now: () => Date = () => new Date()): ForecastCache {
  const entries = new Map<string, CacheEntry>();

  return {
    async get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (now().getTime() >= Date.parse(entry.retainUntil)) {
        entries.delete(key);
        return undefined;
      }
      return entry;
    },
    async put(key, entry) {
      entries.set(key, entry);
    },
    async delete(key) {
      entries.delete(key);
    },
  };
}
