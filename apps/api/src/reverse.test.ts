import { readFileSync } from "node:fs";
import { testClient } from "hono/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOMINATIM_ATTRIBUTION, type ReverseGeocodeResponse } from "@vindy/core";
import { createApp, type ErrorBody } from "./app.ts";
import { createMemoryCache } from "./cache.ts";
import { readConfig } from "./config.ts";

const config = { contact: "test@example.com" };
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const FIXTURES = ["vallikallio", "helsinki", "baltic-sea", "svalbard"] as const;
type FixtureName = (typeof FIXTURES)[number];

interface NominatimFixture {
  coordinates: { lat: number; lon: number };
  url: string;
  status: number;
  headers: Record<string, string | null>;
  recordedAt: string;
  body: string;
}

const fixtures = Object.fromEntries(
  FIXTURES.map((name) => {
    const dir = new URL("../../../packages/core/fixtures/nominatim/", import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(`${name}.meta.json`, dir), "utf8"));
    return [name, { ...meta, body: readFileSync(new URL(`${name}.json`, dir), "utf8") }];
  }),
) as Record<FixtureName, NominatimFixture>;

const RECORDED_AT = new Date(fixtures.helsinki.recordedAt);

function nominatimFake() {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const parsed = new URL(url);
    const lat = Number(parsed.searchParams.get("lat"));
    const lon = Number(parsed.searchParams.get("lon"));
    const fixture = Object.values(fixtures).find((f) => f.coordinates.lat === lat && f.coordinates.lon === lon);
    if (!fixture) throw new Error(`No saved Nominatim response for lat=${lat}, lon=${lon}`);
    return new Response(fixture.body, {
      status: fixture.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  };
  return { fetch, calls };
}

function jsonFetch(payload: unknown, status = 200) {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  };
  return { fetch, calls };
}


beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readConfig: NOMINATIM_URL", () => {

  it("turns off reverse geocoding when empty or whitespace-only", () => {
    expect(readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "" }).nominatimUrl).toBeNull();
    expect(readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "   " }).nominatimUrl).toBeNull();
  });

  it("refuses to start when NOMINATIM_URL is not a valid http(s) URL", () => {
    for (const bad of ["not-a-url", "ftp://nominatim.example.com", "javascript:alert(1)"]) {
      expect(() => readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: bad }), bad).toThrow(/NOMINATIM_URL/);
    }
  });
});

describe("GET /api/reverse: query validation", () => {
  const invalid: [string, Record<string, string>][] = [
    ["missing lat", { lon: "24.94" }],
    ["lat above 90", { lat: "90.1", lon: "24.94" }],
    ["non-numeric lat", { lat: "north", lon: "24.94" }],
    ["exponent notation", { lat: "6e1", lon: "24.94" }],
    ["unknown lang", { lat: "60.17", lon: "24.94", lang: "de" }],
    ["upstream lang no instead of nb", { lat: "60.17", lon: "24.94", lang: "no" }],
  ];

  it.each(invalid)("rejects %s with 400 without calling upstream", async (_label, query) => {
    const { fetch, calls } = nominatimFake();
    const app = createApp({ config, fetch, now: () => RECORDED_AT });
    const res = await app.request(`/api/reverse?${new URLSearchParams(query)}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    expect(calls).toHaveLength(0);
  });
});

describe("GET /api/reverse: upstream request and configuration", () => {

  it("maps each UI language to Nominatim accept-language and keeps their cached answers separate", async () => {
    const calls: URL[] = [];
    const localizedNames: Record<string, string> = {
      en: "Helsinki",
      "fi,en": "Helsinki",
      "sv,en": "Helsingfors",
      "nb,no,en": "Helsingfors",
    };
    const fetch: typeof globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      calls.push(url);
      const acceptLanguage = url.searchParams.get("accept-language") ?? "";
      const parsed = JSON.parse(fixtures.helsinki.body) as { name: string; address: { city: string; suburb?: string } };
      const localized = localizedNames[acceptLanguage] ?? parsed.address.city;
      parsed.name = localized;
      delete parsed.address.suburb;
      parsed.address.city = localized;
      return new Response(JSON.stringify(parsed), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    };
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
    );

    const cases: ["en" | "fi" | "sv" | "nb", string, string][] = [
      ["en", "en", "Helsinki"],
      ["fi", "fi,en", "Helsinki"],
      ["sv", "sv,en", "Helsingfors"],
      ["nb", "nb,no,en", "Helsingfors"],
    ];

    for (const [lang, expectedAcceptLanguage, expectedName] of cases) {
      const res = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94", lang } });
      expect(res.status, lang).toBe(200);
      expect(((await res.json()) as ReverseGeocodeResponse).name, lang).toBe(expectedName);
      expect(calls.at(-1)!.searchParams.get("accept-language"), lang).toBe(expectedAcceptLanguage);
    }
    expect(calls).toHaveLength(4);

    const cachedSv = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94", lang: "sv" } });
    expect(((await cachedSv.json()) as ReverseGeocodeResponse).name).toBe("Helsingfors");
    const cachedEn = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94", lang: "en" } });
    expect(((await cachedEn.json()) as ReverseGeocodeResponse).name).toBe("Helsinki");
    expect(calls).toHaveLength(4);
  });

  it("uses a custom NOMINATIM_URL as the base", async () => {
    const { fetch, calls } = nominatimFake();
    const customConfig = readConfig({
      CONTACT: "test@example.com",
      NOMINATIM_URL: "https://nominatim.internal.example/geo",
    });
    const client = testClient(createApp({ config: customConfig, fetch, now: () => RECORDED_AT }));

    const res = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe("https://nominatim.internal.example/geo/reverse");
  });

  it("returns 404 without any upstream call when NOMINATIM_URL is empty", async () => {
    const { fetch, calls } = nominatimFake();
    const disabledConfig = readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "" });
    const client = testClient(createApp({ config: disabledConfig, fetch, now: () => RECORDED_AT }));

    const res = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(res.status).toBe(404);
    const body = (await res.json()) as ErrorBody;
    expect(body).toEqual({ error: "Current location isn't available on this instance" });
    expect(body).not.toHaveProperty("source");
    expect(calls).toHaveLength(0);
  });
});

describe("GET /api/reverse: response parsing and fixtures", () => {
  it("parses Vallikallio, Espoo at zoom 18 with address layer and excludes street, house, building, city_district and top-level name from response and cache", async () => {
    const cache = createMemoryCache(() => RECORDED_AT);
    const stored: unknown[] = [];
    const spyingCache = {
      get: (key: string) => cache.get(key),
      async put(key: string, entry: Parameters<typeof cache.put>[1]) {
        stored.push({ key, entry });
        await cache.put(key, entry);
      },
      delete: (key: string) => cache.delete(key),
    };
    const { fetch, calls } = nominatimFake();
    const client = testClient(createApp({ config, fetch, cache: spyingCache, now: () => RECORDED_AT }));

    const res = await client.api.reverse.$get({ query: { lat: "60.226134", lon: "24.816362", lang: "en" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ReverseGeocodeResponse;
    expect(body).toEqual({
      name: "Vallikallio, Espoo",
      region: "Uusimaa",
      country: "FI",
      attribution: NOMINATIM_ATTRIBUTION,
    });

    const upstreamUrl = new URL(calls[0]!.url);
    expect(upstreamUrl.searchParams.get("lat")).toBe("60.226");
    expect(upstreamUrl.searchParams.get("lon")).toBe("24.816");
    expect(upstreamUrl.searchParams.get("format")).toBe("jsonv2");
    expect(upstreamUrl.searchParams.get("zoom")).toBe("18");
    expect(upstreamUrl.searchParams.get("layer")).toBe("address");

    const serialized = JSON.stringify({ body, stored });
    for (const forbidden of ["Porarinkatu", "Ajurinmäen päiväkoti", "Suur-Leppävaara", "house_number", "road", "amenity"]) {
      expect(serialized, forbidden).not.toContain(forbidden);
    }
    expect(stored).toHaveLength(1);

    const svalbardRes = await client.api.reverse.$get({ query: { lat: "78.22", lon: "15.63" } });
    expect(svalbardRes.status).toBe(200);
    expect((await svalbardRes.json()) as ReverseGeocodeResponse).toEqual({
      name: "Elvsletta Nord, Longyearbyen",
      country: "NO",
      attribution: NOMINATIM_ATTRIBUTION,
    });
  });

  it("prefers neighbourhood, quarter, suburb with distinct city, town, village, hamlet or municipality, falls back to county then state, and excludes city_district and top-level name", async () => {
    const cases: [string, Record<string, unknown>, { name: string; region?: string; country: string }][] = [
      [
        "neighbourhood over quarter, suburb, city_district and top-level name",
        {
          name: "TopName",
          address: {
            neighbourhood: " Kallio ",
            quarter: "QuarterName",
            suburb: "SuburbName",
            city_district: "DistrictName",
            city: " Helsinki ",
            town: "TownName",
            state: "Uusimaa",
            country_code: "fi",
          },
        },
        { name: "Kallio, Helsinki", region: "Uusimaa", country: "FI" },
      ],
      [
        "quarter over suburb with town",
        {
          address: {
            quarter: "Vallikallio",
            suburb: "Leppävaara",
            town: "Espoo",
            county: "CountyName",
            country_code: "se",
          },
        },
        { name: "Vallikallio, Espoo", region: "CountyName", country: "SE" },
      ],
      [
        "suburb with village",
        {
          address: { suburb: "North End", village: "VillageName", country_code: "no" },
        },
        { name: "North End, VillageName", country: "NO" },
      ],
      [
        "hamlet before municipality",
        {
          address: { hamlet: "HamletName", municipality: "MunicipalityName", country_code: "ie" },
        },
        { name: "HamletName", country: "IE" },
      ],
      [
        "county alone when no local name or settlement exists, omitting matching region",
        {
          address: { county: "County Clare", state: "Munster", country_code: "ie" },
        },
        { name: "County Clare", region: "Munster", country: "IE" },
      ],
      [
        "state alone when no local name, settlement or county exists, omitting matching region",
        {
          address: { state: "Alaska", country_code: "us" },
        },
        { name: "Alaska", country: "US" },
      ],
      [
        "omits region when county fallback matches region ignoring case",
        {
          address: { county: "Essex County", country_code: "us" },
        },
        { name: "Essex County", country: "US" },
      ],
      [
        "municipality alone when no local name, city, town, village or hamlet exists",
        {
          name: "Some Building",
          address: { municipality: "MunicipalityName", country_code: "dk" },
        },
        { name: "MunicipalityName", country: "DK" },
      ],
      [
        "local name alone when no settlement exists",
        {
          address: { neighbourhood: "Kallio", country_code: "fi" },
        },
        { name: "Kallio", country: "FI" },
      ],
      [
        "deduplicates identical local and settlement names ignoring case",
        {
          address: { suburb: "espoo", city: "Espoo", country_code: "fi" },
        },
        { name: "Espoo", country: "FI" },
      ],
    ];

    for (const [label, payload, expected] of cases) {
      const { fetch } = jsonFetch(payload);
      const client = testClient(createApp({ config, fetch, now: () => RECORDED_AT }));
      const res = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
      expect(res.status, label).toBe(200);
      const body = (await res.json()) as ReverseGeocodeResponse;
      expect(body, label).toEqual({ ...expected, attribution: NOMINATIM_ATTRIBUTION });
      if (expected.region === undefined) {
        expect(body, label).not.toHaveProperty("region");
      }
    }
  });
});

describe("GET /api/reverse: caching and in-flight deduplication", () => {
  it("skips a stale city-only v1 cache entry and caches nearby 3-decimal coordinates for 30 days", async () => {
    let current = new Date(RECORDED_AT);
    const cache = createMemoryCache(() => current);
    const futureExpiry = new Date(RECORDED_AT.getTime() + THIRTY_DAYS_MS).toISOString();
    await cache.put("reverse:en:60.226,24.816", {
      value: {
        found: true,
        place: { name: "Espoo", country: "FI", attribution: NOMINATIM_ATTRIBUTION },
      },
      expiresAt: futureExpiry,
      retainUntil: futureExpiry,
    });

    const calls: URL[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      calls.push(new URL(String(input)));
      return new Response(fixtures.vallikallio.body, {
        status: fixtures.vallikallio.status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    };
    const client = testClient(createApp({ config, fetch, cache, now: () => current }));

    const first = await client.api.reverse.$get({ query: { lat: "60.226134", lon: "24.816362", lang: "en" } });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as ReverseGeocodeResponse;
    expect(firstBody.name).toBe("Vallikallio, Espoo");
    expect(calls).toHaveLength(1);

    current = new Date(RECORDED_AT.getTime() + THIRTY_DAYS_MS - 1_000);
    const sameThreeDecimals = await client.api.reverse.$get({ query: { lat: "60.22649", lon: "24.81551", lang: "en" } });
    expect(sameThreeDecimals.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(await sameThreeDecimals.json()).toEqual(firstBody);

    const otherThreeDecimals = await client.api.reverse.$get({ query: { lat: "60.227", lon: "24.816", lang: "en" } });
    expect(otherThreeDecimals.status).toBe(200);
    expect(calls).toHaveLength(2);

    current = new Date(RECORDED_AT.getTime() + THIRTY_DAYS_MS);
    const expired = await client.api.reverse.$get({ query: { lat: "60.226", lon: "24.816", lang: "en" } });
    expect(expired.status).toBe(200);
    expect(calls).toHaveLength(3);
  });

});

describe("GET /api/reverse: error mapping", () => {
  it("returns 422 for the open sea fixture and caches the negative result", async () => {
    let current = new Date(RECORDED_AT);
    const { fetch, calls } = nominatimFake();
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current }),
    );

    const first = await client.api.reverse.$get({ query: { lat: "55.5", lon: "17.0" } });
    expect(first.status).toBe(422);
    const body = (await first.json()) as ErrorBody;
    expect(body).toEqual({ error: "No place found here" });
    expect(body).not.toHaveProperty("source");
    expect(calls).toHaveLength(1);

    current = new Date(RECORDED_AT.getTime() + THIRTY_DAYS_MS - 1_000);
    const second = await client.api.reverse.$get({ query: { lat: "55.5004", lon: "16.9996" } });
    expect(second.status).toBe(422);
    expect(await second.json()).toEqual({ error: "No place found here" });
    expect(calls).toHaveLength(1);
  });

  it("returns 422 and caches it for Unable to geocode, missing country_code, or only excluded name fields", async () => {
    for (const payload of [
      { error: "Unable to geocode" },
      { name: "Baltic Sea", address: {} },
      { name: "Some Building", address: { city_district: "Suur-Leppävaara", country_code: "fi" } },
      { name: "Ajurinmäen päiväkoti", address: { road: "Porarinkatu", house_number: "9", amenity: "Ajurinmäen päiväkoti", country_code: "fi" } },
    ]) {
      const { fetch, calls } = jsonFetch(payload);
      const client = testClient(
        createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
      );

      const first = await client.api.reverse.$get({ query: { lat: "55.5", lon: "17.0" } });
      expect(first.status).toBe(422);
      expect(await first.json()).toEqual({ error: "No place found here" });

      const second = await client.api.reverse.$get({ query: { lat: "55.5", lon: "17.0" } });
      expect(second.status).toBe(422);
      expect(calls).toHaveLength(1);
    }
  });

  const failures: [string, typeof fetch][] = [
    ["a network error occurs", async () => Promise.reject(new TypeError("fetch failed"))],
    ["Nominatim answers with HTTP 429", async () => new Response("Too Many Requests", { status: 429 })],
    ["Nominatim answers with malformed JSON", async () => new Response("{not valid json")],
    ["Nominatim answers with an unexpected error payload", async () => new Response(JSON.stringify({ error: "Overloaded" }))],
  ];

  it.each(failures)("answers 502 with no source field and does not cache when %s", async (_label, failingFetch) => {
    let attempts = 0;
    const fetch: typeof globalThis.fetch = (input, init) => {
      attempts += 1;
      return failingFetch(input, init);
    };
    const client = testClient(
      createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
    );

    const first = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(first.status).toBe(502);
    const body = (await first.json()) as ErrorBody;
    expect(body).toEqual({ error: "Nominatim isn't responding" });
    expect(body).not.toHaveProperty("source");

    const second = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(second.status).toBe(502);
    expect(attempts).toBe(2);
  });

});
