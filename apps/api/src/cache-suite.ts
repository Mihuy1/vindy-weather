import type { SourceForecast } from "@vindy/core";
import { describe, expect, it } from "vitest";
import {
  RETENTION_MS,
  createLookupCache,
  retainUntilFromExpiry,
  type CacheEntry,
  type ForecastCache,
} from "./cache.ts";

export interface CacheFactoryResult {
  cache: ForecastCache;
  close?: () => void | Promise<void>;
}

function sampleForecast(temperature = 2.5, expiresAt = "2026-11-23T18:00:00.000Z"): SourceForecast {
  return {
    source: "fmi",
    coordinates: { lat: 60.1699, lon: 24.9384 },
    intervals: [
      {
        time: "2026-11-23T17:00:00.000Z",
        durationHours: 1,
        condition: "clear",
        isDaylight: false,
        temperature,
      },
    ],
    attribution: {
      text: "Finnish Meteorological Institute, CC BY 4.0",
      url: "https://en.ilmatieteenlaitos.fi/open-data-licence",
    },
    fetchedAt: "2026-11-23T17:00:00.000Z",
    expiresAt,
  };
}

function sampleEntry(options?: {
  temperature?: number;
  expiresAt?: string;
  lastModified?: string;
}): CacheEntry {
  const expiresAt = options?.expiresAt ?? "2026-11-23T18:00:00.000Z";
  const value = sampleForecast(options?.temperature, expiresAt);
  const entry: CacheEntry = {
    value,
    expiresAt,
    retainUntil: retainUntilFromExpiry(expiresAt),
  };
  if (options?.lastModified !== undefined) {
    entry.lastModified = options.lastModified;
  }
  return entry;
}

export function describeForecastCache(
  name: string,
  create: (now: () => Date) => CacheFactoryResult | Promise<CacheFactoryResult>,
) {
  describe(`ForecastCache (${name})`, () => {
    it("returns undefined for a missing key", async () => {
      const current = new Date("2026-11-23T17:00:00.000Z");
      const { cache, close } = await create(() => current);
      try {
        expect(await cache.get("fmi:60.1699,24.9384")).toBeUndefined();
      } finally {
        await close?.();
      }
    });

    it("stores and returns an entry with its expiry and Last-Modified metadata", async () => {
      const current = new Date("2026-11-23T17:00:00.000Z");
      const { cache, close } = await create(() => current);
      try {
        const entry = sampleEntry({ lastModified: "Mon, 23 Nov 2026 16:55:00 GMT" });
        await cache.put("fmi:60.1699,24.9384", entry);
        expect(await cache.get("fmi:60.1699,24.9384")).toEqual(entry);
      } finally {
        await close?.();
      }
    });

    it("overwrites an existing entry", async () => {
      const current = new Date("2026-11-23T17:00:00.000Z");
      const { cache, close } = await create(() => current);
      try {
        const first = sampleEntry({ temperature: 1, expiresAt: "2026-11-23T18:00:00.000Z" });
        const second = sampleEntry({
          temperature: 5,
          expiresAt: "2026-11-23T19:00:00.000Z",
          lastModified: "Mon, 23 Nov 2026 18:00:00 GMT",
        });
        await cache.put("fmi:60.1699,24.9384", first);
        await cache.put("fmi:60.1699,24.9384", second);
        expect(await cache.get("fmi:60.1699,24.9384")).toEqual(second);
      } finally {
        await close?.();
      }
    });

    it("deletes an entry", async () => {
      const current = new Date("2026-11-23T17:00:00.000Z");
      const { cache, close } = await create(() => current);
      try {
        const entry = sampleEntry();
        await cache.put("fmi:60.1699,24.9384", entry);
        await cache.delete("fmi:60.1699,24.9384");
        expect(await cache.get("fmi:60.1699,24.9384")).toBeUndefined();
      } finally {
        await close?.();
      }
    });

    it("keeps an entry after expiry until the 24-hour retention time passes", async () => {
      let current = new Date("2026-11-23T17:00:00.000Z");
      const { cache, close } = await create(() => current);
      try {
        const expiresAt = "2026-11-23T18:00:00.000Z";
        const entry = sampleEntry({ expiresAt });
        await cache.put("fmi:60.1699,24.9384", entry);

        current = new Date(Date.parse(expiresAt) + RETENTION_MS - 1);
        expect(await cache.get("fmi:60.1699,24.9384")).toEqual(entry);

        current = new Date(Date.parse(expiresAt) + RETENTION_MS);
        expect(await cache.get("fmi:60.1699,24.9384")).toBeUndefined();
      } finally {
        await close?.();
      }
    });

    it("stores and expires string lookup entries through createLookupCache", async () => {
      let current = new Date("2026-11-23T17:00:00.000Z");
      const { cache, close } = await create(() => current);
      try {
        const lookup = createLookupCache(cache, () => current);
        const expiresAt = new Date(current.getTime() + RETENTION_MS);
        await lookup.put(
          "nws:point:40.7128,-74.0060",
          "https://api.weather.gov/gridpoints/OKX/33,42/forecast/hourly",
          expiresAt,
        );
        expect(await lookup.get("nws:point:40.7128,-74.0060")).toBe(
          "https://api.weather.gov/gridpoints/OKX/33,42/forecast/hourly",
        );

        current = new Date(expiresAt.getTime() - 1);
        expect(await lookup.get("nws:point:40.7128,-74.0060")).toBe(
          "https://api.weather.gov/gridpoints/OKX/33,42/forecast/hourly",
        );

        current = new Date(expiresAt.getTime());
        expect(await lookup.get("nws:point:40.7128,-74.0060")).toBeUndefined();
      } finally {
        await close?.();
      }
    });
  });
}
