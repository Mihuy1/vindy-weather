import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_METEO_GEOCODING_ATTRIBUTION, type PlaceSearchResponse } from "@vindy/core";
import { createApp, type ErrorBody } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const DAY_MS = 24 * 60 * 60 * 1000;
const FIXTURES = ["helsinki", "springfield", "no-matches"] as const;
type FixtureName = (typeof FIXTURES)[number];

interface GeocodingFixture {
  query: string;
  url: string;
  status: number;
  headers: Record<string, string | null>;
  recordedAt: string;
  body: string;
}

const fixtures = Object.fromEntries(
  FIXTURES.map((name) => {
    const dir = new URL("../../../packages/core/fixtures/openmeteo-geocoding/", import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(`${name}.meta.json`, dir), "utf8"));
    return [name, { ...meta, body: readFileSync(new URL(`${name}.json`, dir), "utf8") }];
  }),
) as Record<FixtureName, GeocodingFixture>;

const RECORDED_AT = new Date(fixtures.helsinki.recordedAt);

function geocodingFake(options?: { cacheControl?: string | null }) {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const name = new URL(url).searchParams.get("name")?.toLowerCase();
    const fixture =
      name === "helsinki"
        ? fixtures.helsinki
        : name === "springfield"
          ? fixtures.springfield
          : fixtures["no-matches"];
    const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
    const cacheControl =
      options && "cacheControl" in options ? options.cacheControl : fixture.headers["cache-control"];
    if (cacheControl) headers.set("Cache-Control", cacheControl);
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function searchPath(query: Record<string, string>): string {
  return `/api/search?${new URLSearchParams(query)}`;
}

async function searchJson(res: Response | Promise<Response>): Promise<PlaceSearchResponse> {
  return (await (await res).json()) as PlaceSearchResponse;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/search: query validation and normalization", () => {
  it("rejects missing, blank, whitespace-only, and over-100-character queries with 400", async () => {
    const { fetch, calls } = geocodingFake();
    const app = createApp({ config, fetch, now: () => RECORDED_AT });

    for (const path of [
      "/api/search",
      searchPath({ q: "" }),
      searchPath({ q: "   \t\n  " }),
      searchPath({ q: "a".repeat(101) }),
    ]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(400);
      const body = (await res.json()) as ErrorBody;
      expect(body).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    }
    expect(calls).toHaveLength(0);
  });

  it("returns an instant empty result for 1-character queries without calling fetch", async () => {
    const fetch: typeof globalThis.fetch = () => {
      throw new Error("1-character queries must not call fetch");
    };
    const app = createApp({ config, fetch, now: () => RECORDED_AT });

    for (const q of ["a", "  h  "]) {
      const res = await app.request(searchPath({ q }));
      expect(res.status).toBe(200);
      expect(await searchJson(res)).toEqual({
        results: [],
        attribution: OPEN_METEO_GEOCODING_ATTRIBUTION,
      });
    }
  });

  it("normalizes whitespace before sending upstream and shares cache entries across whitespace and case variants", async () => {
    const { fetch, calls } = geocodingFake();
    const app = createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT });

    const first = await app.request(searchPath({ q: "  New   \t  York  " }));
    expect(first.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).searchParams.get("name")).toBe("New York");

    const second = await app.request(searchPath({ q: "new york" }));
    expect(second.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});

describe("GET /api/search: upstream request and response shape", () => {

  it("maps each UI language to the Open-Meteo language parameter and keeps their cached answers separate", async () => {
    const calls: URL[] = [];
    const localizedNames: Record<string, string> = {
      en: "Stockholm",
      fi: "Tukholma",
      sv: "Stockholm",
      no: "Stockholm",
    };
    const fetch: typeof globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      calls.push(url);
      const upstreamLang = url.searchParams.get("language") ?? "";
      const parsed = JSON.parse(fixtures.helsinki.body) as { results: { name: string }[] };
      parsed.results[0]!.name = localizedNames[upstreamLang] ?? parsed.results[0]!.name;
      return new Response(JSON.stringify(parsed), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
        },
      });
    };
    const app = createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT });

    const cases: [string, string, string][] = [
      ["en", "en", "Stockholm"],
      ["fi", "fi", "Tukholma"],
      ["sv", "sv", "Stockholm"],
      ["nb", "no", "Stockholm"],
    ];

    for (const [lang, expectedUpstream, expectedName] of cases) {
      const res = await app.request(searchPath({ q: "Stockholm", lang }));
      expect(res.status, lang).toBe(200);
      const body = await searchJson(res);
      expect(body.results[0]!.name, lang).toBe(expectedName);
      expect(calls.at(-1)!.searchParams.get("language"), lang).toBe(expectedUpstream);
    }
    expect(calls).toHaveLength(4);

    const cachedFi = await app.request(searchPath({ q: "Stockholm", lang: "fi" }));
    expect((await searchJson(cachedFi)).results[0]!.name).toBe("Tukholma");
    const cachedEn = await app.request(searchPath({ q: "Stockholm", lang: "en" }));
    expect((await searchJson(cachedEn)).results[0]!.name).toBe("Stockholm");
    expect(calls).toHaveLength(4);
  });

});

describe("GET /api/search: caching", () => {
  it("serves cached hits before expiry and refetches after expiry", async () => {
    let current = new Date(RECORDED_AT);
    const { fetch, calls } = geocodingFake();
    const app = createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current });

    const first = await app.request(searchPath({ q: "Helsinki" }));
    expect(first.status).toBe(200);
    expect(calls).toHaveLength(1);

    current = new Date(RECORDED_AT.getTime() + DAY_MS - 1_000);
    const second = await app.request(searchPath({ q: "helsinki" }));
    expect(second.status).toBe(200);
    expect(calls).toHaveLength(1);

    current = new Date(RECORDED_AT.getTime() + DAY_MS);
    const third = await app.request(searchPath({ q: "Helsinki" }));
    expect(third.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it("keeps source precision and skips an old unversioned cached rounded entry", async () => {
    const cache = createMemoryCache(() => RECORDED_AT);
    const expiresAt = new Date(RECORDED_AT.getTime() + DAY_MS).toISOString();
    await cache.put("search:en:helsinki", {
      value: {
        results: [
          {
            id: "658225",
            name: "Helsinki",
            country: "FI",
            coordinates: { lat: 60.1695, lon: 24.9355 },
            timeZone: "Europe/Helsinki",
          },
        ],
        attribution: OPEN_METEO_GEOCODING_ATTRIBUTION,
      },
      expiresAt,
      retainUntil: expiresAt,
    });
    const { fetch, calls } = geocodingFake();
    const app = createApp({ config, fetch, cache, now: () => RECORDED_AT });

    const res = await app.request(searchPath({ q: "Helsinki", lang: "en" }));
    expect(res.status).toBe(200);
    expect((await searchJson(res)).results[0]!.coordinates).toEqual({ lat: 60.16952, lon: 24.93545 });
    expect(calls).toHaveLength(1);
  });

  it("never serves expired entries when upstream fails", async () => {
    let current = new Date(RECORDED_AT);
    let failUpstream = false;
    const fake = geocodingFake();
    const fetch: typeof globalThis.fetch = (input, init) => {
      if (failUpstream) return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      return fake.fetch(input, init);
    };
    const app = createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current });

    const first = await app.request(searchPath({ q: "Helsinki" }));
    expect(first.status).toBe(200);

    failUpstream = true;
    current = new Date(RECORDED_AT.getTime() + DAY_MS);
    const second = await app.request(searchPath({ q: "Helsinki" }));
    expect(second.status).toBe(502);
    expect(await second.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });
  });
});

describe("GET /api/search: error mapping", () => {
  const failures: [string, typeof fetch][] = [
    ["the fetch fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["Open-Meteo answers with HTTP 429", async () => new Response("Too Many Requests", { status: 429 })],
    ["Open-Meteo answers with malformed JSON", async () => new Response("{not valid json")],
  ];

  it.each(failures)("answers 502 when %s", async (_label, fetch) => {
    const app = createApp({ config, fetch, now: () => RECORDED_AT });
    const res = await app.request(searchPath({ q: "Helsinki" }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });
  });

  it("answers 500 when Open-Meteo rejects the request with HTTP 400", async () => {
    const app = createApp({
      config,
      fetch: async () => new Response(JSON.stringify({ error: true, reason: "Invalid parameter" }), { status: 400 }),
      now: () => RECORDED_AT,
    });
    const res = await app.request(searchPath({ q: "Helsinki" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong" });
  });
});
