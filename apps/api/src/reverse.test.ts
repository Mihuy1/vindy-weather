import { readFileSync } from "node:fs";
import { testClient } from "hono/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NOMINATIM_URL, NOMINATIM_ATTRIBUTION, type ReverseGeocodeResponse } from "@vindy/core";
import { createApp, type ErrorBody } from "./app.ts";
import { createMemoryCache } from "./cache.ts";
import { readConfig } from "./config.ts";

const config = { contact: "test@example.com" };
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const FIXTURES = ["helsinki", "utsjoki", "new-york", "baltic-sea", "svalbard"] as const;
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

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readConfig: NOMINATIM_URL", () => {
  it("defaults to the public Nominatim server when unset", () => {
    expect(readConfig({ CONTACT: "test@example.com" })).toEqual({
      contact: "test@example.com",
      nominatimUrl: DEFAULT_NOMINATIM_URL,
    });
  });

  it("turns off reverse geocoding when empty or whitespace-only", () => {
    expect(readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "" }).nominatimUrl).toBeNull();
    expect(readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "   " }).nominatimUrl).toBeNull();
  });

  it("accepts a custom http or https NOMINATIM_URL", () => {
    expect(readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "https://geo.example.com/nominatim" })).toEqual({
      contact: "test@example.com",
      nominatimUrl: "https://geo.example.com/nominatim",
    });
    expect(readConfig({ CONTACT: "test@example.com", NOMINATIM_URL: "http://localhost:8080" }).nominatimUrl).toBe(
      "http://localhost:8080",
    );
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
    ["missing lon", { lat: "60.17" }],
    ["missing both", {}],
    ["lat above 90", { lat: "90.1", lon: "24.94" }],
    ["lat below -90", { lat: "-91", lon: "24.94" }],
    ["lon above 180", { lat: "60.17", lon: "180.5" }],
    ["lon below -180", { lat: "60.17", lon: "-181" }],
    ["non-numeric lat", { lat: "north", lon: "24.94" }],
    ["empty lon", { lat: "60.17", lon: "" }],
    ["exponent notation", { lat: "6e1", lon: "24.94" }],
    ["Infinity", { lat: "60.17", lon: "Infinity" }],
    ["unknown lang", { lat: "60.17", lon: "24.94", lang: "de" }],
    ["upstream lang no instead of nb", { lat: "60.17", lon: "24.94", lang: "no" }],
    ["empty lang", { lat: "60.17", lon: "24.94", lang: "" }],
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
  it("rounds coordinates to 2 decimals and sends the required Nominatim query parameters and User-Agent", async () => {
    const { fetch, calls } = nominatimFake();
    const client = testClient(createApp({ config, fetch, now: () => RECORDED_AT }));

    const res = await client.api.reverse.$get({ query: { lat: "60.169912", lon: "24.938376" } });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("User-Agent")).toContain("test@example.com");

    const url = new URL(calls[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe("https://nominatim.openstreetmap.org/reverse");
    expect(url.searchParams.get("lat")).toBe("60.17");
    expect(url.searchParams.get("lon")).toBe("24.94");
    expect(url.searchParams.get("format")).toBe("jsonv2");
    expect(url.searchParams.get("zoom")).toBe("10");
    expect(url.searchParams.get("layer")).toBe("address");
    expect(url.searchParams.get("accept-language")).toBe("en");
  });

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
      const parsed = JSON.parse(fixtures.helsinki.body) as { name: string; address: { city: string } };
      const localized = localizedNames[acceptLanguage] ?? parsed.address.city;
      parsed.name = localized;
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
  it("parses Helsinki, Utsjoki, New York, and Svalbard (fallback name, no region)", async () => {
    const { fetch } = nominatimFake();
    const client = testClient(createApp({ config, fetch, now: () => RECORDED_AT }));

    const helsinkiRes = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(helsinkiRes.status).toBe(200);
    expect((await helsinkiRes.json()) as ReverseGeocodeResponse).toEqual({
      name: "Helsinki",
      region: "Uusimaa",
      country: "FI",
      attribution: NOMINATIM_ATTRIBUTION,
    });

    const utsjokiRes = await client.api.reverse.$get({ query: { lat: "69.91", lon: "27.03" } });
    expect(utsjokiRes.status).toBe(200);
    expect((await utsjokiRes.json()) as ReverseGeocodeResponse).toEqual({
      name: "Utsjoki",
      region: "Lapland",
      country: "FI",
      attribution: NOMINATIM_ATTRIBUTION,
    });

    const newYorkRes = await client.api.reverse.$get({ query: { lat: "40.71", lon: "-74.01" } });
    expect(newYorkRes.status).toBe(200);
    expect((await newYorkRes.json()) as ReverseGeocodeResponse).toEqual({
      name: "New York",
      region: "New York",
      country: "US",
      attribution: NOMINATIM_ATTRIBUTION,
    });

    const svalbardRes = await client.api.reverse.$get({ query: { lat: "78.22", lon: "15.63" } });
    expect(svalbardRes.status).toBe(200);
    const svalbard = (await svalbardRes.json()) as ReverseGeocodeResponse;
    expect(svalbard).toEqual({
      name: "Nordenskiöld Land",
      country: "NO",
      attribution: NOMINATIM_ATTRIBUTION,
    });
    expect(svalbard).not.toHaveProperty("region");
  });

  it("follows the name fallback order city -> town -> village -> municipality -> name and region state -> county", async () => {
    const cases: [string, Record<string, unknown>, { name: string; region?: string; country: string }][] = [
      [
        "city over town/village/municipality/name",
        {
          name: "TopName",
          address: {
            city: "CityName",
            town: "TownName",
            village: "VillageName",
            municipality: "MunicipalityName",
            state: "StateName",
            county: "CountyName",
            country_code: "fi",
          },
        },
        { name: "CityName", region: "StateName", country: "FI" },
      ],
      [
        "town when city is absent",
        {
          name: "TopName",
          address: {
            town: "TownName",
            village: "VillageName",
            municipality: "MunicipalityName",
            county: "CountyName",
            country_code: "se",
          },
        },
        { name: "TownName", region: "CountyName", country: "SE" },
      ],
      [
        "village when city and town are absent",
        {
          name: "TopName",
          address: { village: "VillageName", municipality: "MunicipalityName", country_code: "no" },
        },
        { name: "VillageName", country: "NO" },
      ],
      [
        "municipality when city, town, and village are absent",
        {
          name: "TopName",
          address: { municipality: "MunicipalityName", country_code: "dk" },
        },
        { name: "MunicipalityName", country: "DK" },
      ],
      [
        "top-level name when all address settlement fields are absent",
        {
          name: "TopName",
          address: { country_code: "us" },
        },
        { name: "TopName", country: "US" },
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
  it("answers nearby coordinates that round to the same 2 decimals from one upstream call for 30 days", async () => {
    let current = new Date(RECORDED_AT);
    const cache = createMemoryCache(() => current);
    const { fetch, calls } = nominatimFake();
    const client = testClient(createApp({ config, fetch, cache, now: () => current }));

    const first = await client.api.reverse.$get({ query: { lat: "60.169912", lon: "24.938376" } });
    expect(first.status).toBe(200);
    expect(calls).toHaveLength(1);

    current = new Date(RECORDED_AT.getTime() + THIRTY_DAYS_MS - 1_000);
    const second = await client.api.reverse.$get({ query: { lat: "60.174", lon: "24.944" } });
    expect(second.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(await second.json()).toEqual(await first.json());

    current = new Date(RECORDED_AT.getTime() + THIRTY_DAYS_MS);
    const third = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(third.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it("makes one upstream call for two concurrent identical requests", async () => {
    const fake = nominatimFake();
    const gate = deferred<void>();
    const started = deferred<void>();
    const heldFetch: typeof fetch = async (input, init) => {
      started.resolve();
      await gate.promise;
      return fake.fetch(input, init);
    };
    const client = testClient(
      createApp({ config, fetch: heldFetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT }),
    );

    const req1 = client.api.reverse.$get({ query: { lat: "60.1699", lon: "24.9384" } });
    await started.promise;
    const req2 = client.api.reverse.$get({ query: { lat: "60.174", lon: "24.944" } });
    await new Promise((resolve) => setTimeout(resolve, 0));

    gate.resolve();
    const [res1, res2] = await Promise.all([req1, req2]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    expect(await res1.json()).toEqual(await res2.json());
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
    const second = await client.api.reverse.$get({ query: { lat: "55.504", lon: "16.996" } });
    expect(second.status).toBe(422);
    expect(await second.json()).toEqual({ error: "No place found here" });
    expect(calls).toHaveLength(1);
  });

  it("returns 422 and caches it for Unable to geocode and missing country_code or name", async () => {
    for (const payload of [
      { error: "Unable to geocode" },
      { name: "Baltic Sea", address: {} },
      { name: "", address: { country_code: "fi" } },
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
    ["the request times out", async () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["the request is aborted", async () => Promise.reject(new DOMException("aborted", "AbortError"))],
    ["Nominatim answers with HTTP 500", async () => new Response("Internal Server Error", { status: 500 })],
    ["Nominatim answers with HTTP 503", async () => new Response("Service Unavailable", { status: 503 })],
    ["Nominatim answers with HTTP 429", async () => new Response("Too Many Requests", { status: 429 })],
    ["Nominatim answers with malformed JSON", async () => new Response("{not valid json")],
    ["Nominatim answers with non-object JSON", async () => new Response("[]")],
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

  it("answers 500 when Nominatim rejects the request with HTTP 400", async () => {
    const client = testClient(
      createApp({
        config,
        fetch: async () => new Response("Bad Request", { status: 400 }),
        now: () => RECORDED_AT,
      }),
    );
    const res = await client.api.reverse.$get({ query: { lat: "60.17", lon: "24.94" } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong" });
  });
});
