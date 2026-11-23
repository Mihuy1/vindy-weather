import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SourceForecast } from "@vindy/core";
import type { CacheEntry, ForecastCache } from "./cache.ts";

interface CacheRow {
  value: string;
  expires_at: string;
  retain_until: string;
  last_modified: string | null;
}

export interface SqliteCacheHandle {
  cache: ForecastCache;
  close(): void;
}

export function createSqliteCache(
  dbPath: string,
  now: () => Date = () => new Date(),
): SqliteCacheHandle {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS forecast_cache (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      retain_until TEXT NOT NULL,
      last_modified TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_forecast_cache_retain_until
      ON forecast_cache (retain_until);
  `);

  const selectRow = db.prepare(
    "SELECT value, expires_at, retain_until, last_modified FROM forecast_cache WHERE key = ?",
  );
  const upsertRow = db.prepare(`
    INSERT INTO forecast_cache (key, value, expires_at, retain_until, last_modified)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      expires_at = excluded.expires_at,
      retain_until = excluded.retain_until,
      last_modified = excluded.last_modified
  `);
  const deleteRow = db.prepare("DELETE FROM forecast_cache WHERE key = ?");
  const pruneExpired = db.prepare("DELETE FROM forecast_cache WHERE retain_until <= ?");

  const cache: ForecastCache = {
    async get(key) {
      const row = selectRow.get(key) as CacheRow | undefined;
      if (!row) return undefined;
      if (now().getTime() >= Date.parse(row.retain_until)) {
        deleteRow.run(key);
        return undefined;
      }
      const entry: CacheEntry = {
        value: JSON.parse(row.value) as SourceForecast,
        expiresAt: row.expires_at,
        retainUntil: row.retain_until,
      };
      if (row.last_modified !== null) {
        entry.lastModified = row.last_modified;
      }
      return entry;
    },
    async put(key, entry) {
      upsertRow.run(
        key,
        JSON.stringify(entry.value),
        entry.expiresAt,
        entry.retainUntil,
        entry.lastModified ?? null,
      );
      pruneExpired.run(now().toISOString());
    },
    async delete(key) {
      deleteRow.run(key);
    },
  };

  return {
    cache,
    close() {
      db.close();
    },
  };
}
