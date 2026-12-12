import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_METEO_GEOCODING_ATTRIBUTION, type PlaceLookupResponse } from "@vindy/core";
import { createApp, type ErrorBody } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const DAY_MS = 24 * 60 * 60 * 1000;
const FIXTURES = ["prague.fi", "prague.sv", "not-found"] as const;
type FixtureName = (typeof FIXTURES)[number];

interface PlaceFixture {
  id: string;
  language: string;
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
) as Record<FixtureName, PlaceFixture>;

const RECORDED_AT = new Date(fixtures["prague.sv"].recordedAt);

function placeFake(options?: { cacheControl?: string | null }) {
  const calls: { url: string; headers: Headers }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const parsed = new URL(url);
    const id = parsed.searchParams.get("id");
    const language = parsed.searchParams.get("language");
    let fixture: PlaceFixture;
    if (id !== "3067696") {
      fixture = fixtures["not-found"];
    } else if (language === "sv") {
      fixture = fixtures["prague.sv"];
    } else if (language === "fi" || language === "no") {
      fixture = fixtures["prague.fi"];
    } else {
      const body = JSON.parse(fixtures["prague.sv"].body) as { name: string };
      body.name = "Prague";
      fixture = { ...fixtures["prague.sv"], body: JSON.stringify(body) };
    }
    const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
    const cacheControl =
      options && "cacheControl" in options ? options.cacheControl : fixture.headers["cache-control"];
    if (cacheControl) headers.set("Cache-Control", cacheControl);
    return new Response(fixture.body, { status: fixture.status, headers });
  };
  return { fetch, calls };
}

function placePath(query: Record<string, string>): string {
  return `/api/place?${new URLSearchParams(query)}`;
}

async function placeJson(res: Response | Promise<Response>): Promise<PlaceLookupResponse> {
  return (await (await res).json()) as PlaceLookupResponse;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/place: query validation", () => {
  it("rejects missing, non-integer, zero, negative, or out-of-range ids with 400", async () => {
    const { fetch, calls } = placeFake();
    const app = createApp({ config, fetch, now: () => RECORDED_AT });

    for (const path of [
      "/api/place",
      placePath({ id: "" }),
      placePath({ id: "0" }),
      placePath({ id: "-5" }),
      placePath({ id: "abc" }),
      placePath({ id: "3.14" }),
      placePath({ id: "2147483648" }),
    ]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(400);
      expect((await res.json()) as ErrorBody).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    }
    expect(calls).toHaveLength(0);
  });

  it("rejects an unknown lang with 400 without calling upstream", async () => {
    const { fetch, calls } = placeFake();
    const app = createApp({ config, fetch, now: () => RECORDED_AT });

    for (const lang of ["de", "no", "EN", ""]) {
      const res = await app.request(placePath({ id: "3067696", lang }));
      expect(res.status, lang).toBe(400);
      expect(await res.json()).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    }
    expect(calls).toHaveLength(0);
  });
});

describe("GET /api/place: upstream request, language mapping, and caching", () => {
  it("returns the place name in the requested language, maps nb to no, and caches per id and language", async () => {
    const { fetch, calls } = placeFake();
    const app = createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT });

    const cases: [string, string, string][] = [
      ["en", "en", "Prague"],
      ["fi", "fi", "Praha"],
      ["sv", "sv", "Prag"],
      ["nb", "no", "Praha"],
    ];

    for (const [lang, expectedUpstream, expectedName] of cases) {
      const res = await app.request(placePath({ id: "3067696", lang }));
      expect(res.status, lang).toBe(200);
      const body = await placeJson(res);
      expect(body.name, lang).toBe(expectedName);
      expect(body.attribution).toEqual(OPEN_METEO_GEOCODING_ATTRIBUTION);
      const upstream = new URL(calls.at(-1)!.url);
      expect(`${upstream.origin}${upstream.pathname}`).toBe("https://geocoding-api.open-meteo.com/v1/get");
      expect(upstream.searchParams.get("id")).toBe("3067696");
      expect(upstream.searchParams.get("language")).toBe(expectedUpstream);
      expect(calls.at(-1)!.headers.get("User-Agent")).toContain("test@example.com");
    }
    expect(calls).toHaveLength(4);

    const repeatSv = await app.request(placePath({ id: "3067696", lang: "sv" }));
    expect((await placeJson(repeatSv)).name).toBe("Prag");
    const repeatDefault = await app.request(placePath({ id: "3067696" }));
    expect((await placeJson(repeatDefault)).name).toBe("Prague");
    expect(calls).toHaveLength(4);
  });

  it("refetches after expiry and never serves expired entries when upstream fails", async () => {
    let current = new Date(RECORDED_AT);
    let failUpstream = false;
    const fake = placeFake();
    const fetch: typeof globalThis.fetch = (input, init) => {
      if (failUpstream) return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      return fake.fetch(input, init);
    };
    const app = createApp({ config, fetch, cache: createMemoryCache(() => current), now: () => current });

    const first = await app.request(placePath({ id: "3067696", lang: "sv" }));
    expect(first.status).toBe(200);
    expect(fake.calls).toHaveLength(1);

    current = new Date(RECORDED_AT.getTime() + DAY_MS - 1_000);
    const second = await app.request(placePath({ id: "3067696", lang: "sv" }));
    expect(second.status).toBe(200);
    expect(fake.calls).toHaveLength(1);

    failUpstream = true;
    current = new Date(RECORDED_AT.getTime() + DAY_MS);
    const third = await app.request(placePath({ id: "3067696", lang: "sv" }));
    expect(third.status).toBe(502);
    expect(await third.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });
  });

  it("returns 404 and caches it when Open-Meteo reports Location ID not found", async () => {
    const { fetch, calls } = placeFake();
    const app = createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT });

    const first = await app.request(placePath({ id: "999999999", lang: "en" }));
    expect(first.status).toBe(404);
    expect(await first.json()).toEqual({ error: "Place not found" });

    const second = await app.request(placePath({ id: "999999999", lang: "en" }));
    expect(second.status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  it("deduplicates concurrent in-flight requests for the same id and language", async () => {
    let fetchCount = 0;
    let resolveFetch!: (response: Response) => void;
    const fetch: typeof globalThis.fetch = () => {
      fetchCount++;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    };
    const app = createApp({ config, fetch, cache: createMemoryCache(() => RECORDED_AT), now: () => RECORDED_AT });

    const req1 = app.request(placePath({ id: "3067696", lang: "sv" }));
    const req2 = app.request(placePath({ id: "3067696", lang: "sv" }));

    await vi.waitFor(() => expect(fetchCount).toBe(1));
    resolveFetch(
      new Response(fixtures["prague.sv"].body, {
        status: 200,
        headers: { "Cache-Control": "public, max-age=86400" },
      }),
    );

    const [res1, res2] = await Promise.all([req1, req2]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(fetchCount).toBe(1);
    expect(await placeJson(res1)).toEqual(await placeJson(res2));
  });
});

describe("GET /api/place: error mapping", () => {
  it("answers 502 when Open-Meteo fails or returns unparseable JSON", async () => {
    const failingApp = createApp({
      config,
      fetch: async () => new Response("Service Unavailable", { status: 503 }),
      now: () => RECORDED_AT,
    });
    const res1 = await failingApp.request(placePath({ id: "3067696", lang: "sv" }));
    expect(res1.status).toBe(502);
    expect(await res1.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });

    const badJsonApp = createApp({
      config,
      fetch: async () => new Response("{not valid json", { status: 200 }),
      now: () => RECORDED_AT,
    });
    const res2 = await badJsonApp.request(placePath({ id: "3067696", lang: "sv" }));
    expect(res2.status).toBe(502);
    expect(await res2.json()).toEqual({ error: "Open-Meteo isn't responding", source: "openmeteo" });
  });

  it("answers 500 when Open-Meteo rejects the request with an unexpected HTTP 400", async () => {
    const app = createApp({
      config,
      fetch: async () => new Response(JSON.stringify({ error: true, reason: "Invalid parameter" }), { status: 400 }),
      now: () => RECORDED_AT,
    });
    const res = await app.request(placePath({ id: "3067696", lang: "sv" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong" });
  });
});
