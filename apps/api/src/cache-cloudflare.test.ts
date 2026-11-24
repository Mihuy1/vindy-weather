import { readFileSync } from "node:fs";
import type { Forecast, SourceForecast } from "@vindy/core";
import { testClient } from "hono/testing";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { RETENTION_MS, retainUntilFromExpiry, type CacheEntry } from "./cache.ts";
import { createCloudflareCache, type CacheApi } from "./cache-cloudflare.ts";
import { describeForecastCache } from "./cache-suite.ts";

const config = { contact: "test@example.com" };
const RECORDED_AT = new Date("2026-11-23T16:59:57.871Z");

interface StoredResponse {
  body: string;
  headers: [string, string][];
}

function createFakeCacheApi() {
  const store = new Map<string, StoredResponse>();
  const deleteCalls: string[] = [];

  const api: CacheApi = {
    async match(request) {
      const stored = store.get(request);
      if (!stored) return undefined;
      return new Response(stored.body, { headers: stored.headers });
    },
    async put(request, response) {
      const body = await response.text();
      store.set(request, { body, headers: [...response.headers.entries()] });
    },
    async delete(request) {
      deleteCalls.push(request);
      return store.delete(request);
    },
  };

  return { api, store, deleteCalls };
}

function helsinkiFixture() {
  const dir = new URL("../../../packages/core/fixtures/fmi/", import.meta.url);
  const meta = JSON.parse(readFileSync(new URL("helsinki.json", dir), "utf8")) as {
    coordinates: { lat: number; lon: number };
    status: number;
    headers: { "cache-control": string | null };
  };
  const body = readFileSync(new URL("helsinki.xml", dir), "utf8");
  return { ...meta, body };
}

function fakeFmiFetch() {
  const fixture = helsinkiFixture();
  const calls: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    calls.push(String(input));
    const headers = new Headers({ "Content-Type": "text/xml" });
    if (fixture.headers["cache-control"]) {
      headers.set("Cache-Control", fixture.headers["cache-control"]);
    }
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function sampleEntry(expiresAt = "2026-11-23T18:00:00.000Z"): CacheEntry {
  const value: SourceForecast = {
    source: "fmi",
    coordinates: { lat: 60.1699, lon: 24.9384 },
    intervals: [
      {
        time: "2026-11-23T17:00:00.000Z",
        durationHours: 1,
        condition: "clear",
        isDaylight: false,
        temperature: 2.5,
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

describeForecastCache("cloudflare", (now) => {
  const { api } = createFakeCacheApi();
  return { cache: createCloudflareCache({ cache: api, now }) };
});

describe("createCloudflareCache", () => {
  it("writes JSON responses with Cache-Control max-age matching remaining retention", async () => {
    let current = new Date("2026-11-23T17:00:00.000Z");
    const { api, store } = createFakeCacheApi();
    const cache = createCloudflareCache({ cache: api, now: () => current });
    const key = "fmi:60.1699,24.9384";
    const entry = sampleEntry("2026-11-23T18:00:00.000Z");

    await cache.put(key, entry);

    const url = `https://cache.vindy.internal/forecast/${encodeURIComponent(key)}`;
    const stored = store.get(url);
    expect(stored).toBeDefined();
    const headers = new Headers(stored!.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("cache-control")).toBe(`public, max-age=${(60 * 60 * 1000 + RETENTION_MS) / 1000}`);

    current = new Date("2026-11-26T00:00:00.000Z");
    await cache.put(key, entry);
    const expiredHeaders = new Headers(store.get(url)!.headers);
    expect(expiredHeaders.get("cache-control")).toBe("public, max-age=0");
  });

  it("deletes an entry once its retention time has passed", async () => {
    let current = new Date("2026-11-23T17:00:00.000Z");
    const { api, deleteCalls } = createFakeCacheApi();
    const cache = createCloudflareCache({ cache: api, now: () => current });
    const key = "fmi:60.1699,24.9384";
    const entry = sampleEntry("2026-11-23T18:00:00.000Z");

    await cache.put(key, entry);
    current = new Date(Date.parse(entry.retainUntil));

    expect(await cache.get(key)).toBeUndefined();
    expect(deleteCalls).toEqual([`https://cache.vindy.internal/forecast/${encodeURIComponent(key)}`]);
  });

  it("returns undefined for corrupt cached payloads", async () => {
    const { api, store } = createFakeCacheApi();
    const cache = createCloudflareCache({ cache: api, now: () => RECORDED_AT });
    const key = "fmi:60.1699,24.9384";
    const url = `https://cache.vindy.internal/forecast/${encodeURIComponent(key)}`;

    store.set(url, { body: "not-json", headers: [["content-type", "application/json"]] });
    expect(await cache.get(key)).toBeUndefined();

    store.set(url, { body: JSON.stringify({ wrong: true }), headers: [["content-type", "application/json"]] });
    expect(await cache.get(key)).toBeUndefined();
  });

  it("degrades to a no-op when no Cache API is available", async () => {
    const cache = createCloudflareCache({ now: () => RECORDED_AT });
    const entry = sampleEntry();

    await expect(cache.put("fmi:60.1699,24.9384", entry)).resolves.toBeUndefined();
    await expect(cache.get("fmi:60.1699,24.9384")).resolves.toBeUndefined();
    await expect(cache.delete("fmi:60.1699,24.9384")).resolves.toBeUndefined();
  });

  it("serves a normal 200 forecast when the Cache API stores nothing", async () => {
    const noopCacheApi: CacheApi = {
      match: vi.fn(async () => undefined),
      put: vi.fn(async () => {}),
      delete: vi.fn(async () => false),
    };
    const { fetch, calls } = fakeFmiFetch();
    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createCloudflareCache({ cache: noopCacheApi, now: () => RECORDED_AT }),
        now: () => RECORDED_AT,
      }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const firstRes = await client.api.forecast.$get({ query });
    const secondRes = await client.api.forecast.$get({ query });

    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);
    expect(calls).toHaveLength(2);
    const body = (await firstRes.json()) as Forecast;
    expect(body.source).toBe("fmi");
  });

  it("serves a normal 200 forecast when the Cache API throws on match, put, and delete", async () => {
    const failingCacheApi: CacheApi = {
      match: vi.fn(async () => {
        throw new Error("cache match failed");
      }),
      put: vi.fn(async () => {
        throw new Error("cache put failed");
      }),
      delete: vi.fn(async () => {
        throw new Error("cache delete failed");
      }),
    };
    const cache = createCloudflareCache({ cache: failingCacheApi, now: () => RECORDED_AT });
    const { fetch, calls } = fakeFmiFetch();
    const client = testClient(createApp({ config, fetch, cache, now: () => RECORDED_AT }));
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const res = await client.api.forecast.$get({ query });

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    const body = (await res.json()) as Forecast;
    expect(body.source).toBe("fmi");
    await expect(cache.delete("fmi:60.1699,24.9384")).resolves.toBeUndefined();
  });

  it("reuses a cached forecast within expiry when the Cache API works", async () => {
    let current = new Date(RECORDED_AT);
    const { api } = createFakeCacheApi();
    const { fetch, calls } = fakeFmiFetch();
    const client = testClient(
      createApp({
        config,
        fetch,
        cache: createCloudflareCache({ cache: api, now: () => current }),
        now: () => current,
      }),
    );
    const query = { source: "fmi" as const, lat: "60.1699", lon: "24.9384", tz: "Europe/Helsinki" };

    const firstRes = await client.api.forecast.$get({ query });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as Forecast;

    current = new Date(RECORDED_AT.getTime() + 10 * 60_000);
    const secondRes = await client.api.forecast.$get({ query });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as Forecast;

    expect(calls).toHaveLength(1);
    expect(second.expiresAt).toBe(first.expiresAt);
    expect(second.fetchedAt).toBe(first.fetchedAt);
  });
});
