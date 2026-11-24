import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SourceForecast } from "@vindy/core";
import { describe, expect, it } from "vitest";
import { RETENTION_MS, retainUntilFromExpiry, type CacheEntry } from "./cache.ts";
import { createSqliteCache } from "./cache-sqlite.ts";
import { describeForecastCache } from "./cache-suite.ts";

describeForecastCache("sqlite", (now) => createSqliteCache(":memory:", now));

function makeEntry(expiresAt: string, temperature = 3): CacheEntry {
  const value: SourceForecast = {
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
  return {
    value,
    expiresAt,
    retainUntil: retainUntilFromExpiry(expiresAt),
  };
}

describe("createSqliteCache", () => {
  it("creates the database in a fresh, empty directory and persists entries", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "vindy-sqlite-cache-"));
    const dbPath = path.join(dir, "nested", "cache.sqlite");
    const now = () => new Date("2026-11-23T17:00:00.000Z");

    try {
      const entry = makeEntry("2026-11-23T18:00:00.000Z");
      const first = createSqliteCache(dbPath, now);
      try {
        await first.cache.put("fmi:60.1699,24.9384", entry);
      } finally {
        first.close();
      }

      const second = createSqliteCache(dbPath, now);
      try {
        expect(await second.cache.get("fmi:60.1699,24.9384")).toEqual(entry);
      } finally {
        second.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("removes rows past their retention time when a new entry is written", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "vindy-sqlite-prune-"));
    const dbPath = path.join(dir, "cache.sqlite");
    let current = new Date("2026-11-23T17:00:00.000Z");

    try {
      const { cache, close } = createSqliteCache(dbPath, () => current);
      try {
        const oldExpiresAt = "2026-11-23T18:00:00.000Z";
        await cache.put("fmi:60.1699,24.9384", makeEntry(oldExpiresAt, 1));

        current = new Date(Date.parse(oldExpiresAt) + RETENTION_MS);
        const freshExpiresAt = new Date(current.getTime() + 60 * 60 * 1000).toISOString();
        await cache.put("fmi:61.4978,23.7610", makeEntry(freshExpiresAt, 4));
      } finally {
        close();
      }

      const inspectDb = new DatabaseSync(dbPath);
      try {
        const rows = inspectDb
          .prepare("SELECT key FROM forecast_cache ORDER BY key")
          .all() as Array<{ key: string }>;
        expect(rows).toEqual([{ key: "fmi:61.4978,23.7610" }]);
      } finally {
        inspectDb.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
