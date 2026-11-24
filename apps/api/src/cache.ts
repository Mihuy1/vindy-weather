import type { SourceForecast } from "@vindy/core";

export const RETENTION_MS = 24 * 60 * 60 * 1000;

export interface CacheEntry {
  value: SourceForecast;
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
