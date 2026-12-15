import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RADAR_MAX_AGE, type SourceRadar } from "@vindy/core";
import { createApp, type ErrorBody } from "./app.ts";

const config = { contact: "test@example.com" };
const dir = new URL("../../../packages/core/fixtures/librewxr/", import.meta.url);
const WEATHER_MAPS = readFileSync(new URL("weather-maps.json", dir), "utf8");
const RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("weather-maps.meta.json", dir), "utf8")) as { recordedAt: string }).recordedAt,
);
const fmiDir = new URL("../../../packages/core/fixtures/fmi-radar/", import.meta.url);
const FMI_CAPABILITIES = readFileSync(new URL("capabilities.xml", fmiDir), "utf8");
const FMI_RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("capabilities.meta.json", fmiDir), "utf8")) as { recordedAt: string }).recordedAt,
);

function upstream(respond: () => Response | Promise<Response> = () => new Response(WEATHER_MAPS, { status: 200 })) {
  const calls: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    calls.push(String(input));
    return respond();
  };
  return { fetch, calls };
}

function clock(start = RECORDED_AT) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/radar: query validation", () => {
  it.each([
    ["missing country", "/api/radar"],
    ["three-letter country", "/api/radar?country=FIN"],
    ["non-alpha country", "/api/radar?country=1A"],
  ])("rejects %s with 400 without calling the source", async (_case, path) => {
    const { fetch, calls } = upstream();
    const res = await createApp({ config, fetch, now: () => RECORDED_AT }).request(path);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/^Invalid query/) } satisfies ErrorBody);
    expect(calls).toEqual([]);
  });
});

describe("GET /api/radar: response and caching", () => {
  it("returns observed radar frames, tileSize, CC BY 4.0 attribution, and 5-minute expiry", async () => {
    const { fetch, calls } = upstream();
    const res = await createApp({ config, fetch, now: () => RECORDED_AT }).request("/api/radar?country=se");

    expect(res.status).toBe(200);
    expect(calls).toEqual(["https://api.librewxr.net/public/weather-maps.json"]);
    const body = (await res.json()) as SourceRadar;
    expect(body).toMatchObject({
      source: "librewxr",
      tileSize: 256,
      attribution: {
        text: "LibreWXR, CC BY 4.0",
        url: "https://librewxr.net/",
      },
      fetchedAt: RECORDED_AT.toISOString(),
      expiresAt: new Date(RECORDED_AT.getTime() + RADAR_MAX_AGE).toISOString(),
    });
    expect(body.frames).toHaveLength(7);
    expect(body.frames[0]).toEqual({
      time: "2026-12-15T12:40:00.000Z",
      urlTemplate: "https://api.librewxr.net/v2/radar/1797338400/256/{z}/{x}/{y}/2/1_1.png",
    });
    expect(body.frames.at(-1)).toEqual({
      time: "2026-12-15T13:40:00.000Z",
      urlTemplate: "https://api.librewxr.net/v2/radar/1797342000/256/{z}/{x}/{y}/2/1_1.png",
    });
  });

  it("caches radar metadata across countries for RADAR_MAX_AGE and refetches after expiry", async () => {
    const { fetch, calls } = upstream();
    const { now, advance } = clock();
    const app = createApp({ config, fetch, now });

    const first = (await (await app.request("/api/radar?country=SE")).json()) as SourceRadar;
    advance(RADAR_MAX_AGE - 1);
    const second = (await (await app.request("/api/radar?country=US")).json()) as SourceRadar;

    expect(calls).toHaveLength(1);
    expect(second).toEqual(first);

    advance(1);
    const third = (await (await app.request("/api/radar?country=DE")).json()) as SourceRadar;
    expect(calls).toHaveLength(2);
    expect(third.fetchedAt).toBe(new Date(RECORDED_AT.getTime() + RADAR_MAX_AGE).toISOString());
  });

  it("coalesces concurrent requests into one upstream fetch", async () => {
    const fake = upstream();
    const started = deferred<void>();
    const gate = deferred<void>();
    const heldFetch: typeof globalThis.fetch = async (input) => {
      started.resolve();
      await gate.promise;
      return fake.fetch(input);
    };
    const app = createApp({ config, fetch: heldFetch, now: () => RECORDED_AT });

    const first = app.request("/api/radar?country=SE");
    await started.promise;
    const second = app.request("/api/radar?country=DE");
    await new Promise((resolve) => setTimeout(resolve, 0));

    gate.resolve();
    const [firstRes, secondRes] = await Promise.all([first, second]);

    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    expect(await firstRes.json()).toEqual(await secondRes.json());
  });

  it("answers 502 instead of serving expired radar metadata when upstream fails", async () => {
    let up = true;
    const { fetch } = upstream(() => (up ? new Response(WEATHER_MAPS, { status: 200 }) : new Response("", { status: 503 })));
    const { now, advance } = clock();
    const app = createApp({ config, fetch, now });

    expect((await app.request("/api/radar?country=SE")).status).toBe(200);
    up = false;
    advance(RADAR_MAX_AGE);
    const res = await app.request("/api/radar?country=SE");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "LibreWXR isn't responding", source: "librewxr" } satisfies ErrorBody);
  });
});

describe("GET /api/radar: Finland", () => {
  it.each(["FI", "fi"])("serves FMI radar for country=%s", async (country) => {
    const { fetch, calls } = upstream(() => new Response(FMI_CAPABILITIES, { status: 200 }));
    const res = await createApp({ config, fetch, now: () => FMI_RECORDED_AT }).request(`/api/radar?country=${country}`);

    expect(res.status).toBe(200);
    expect(calls).toEqual([
      "https://openwms.fmi.fi/geoserver/Radar/suomi_rr_eureffin/wms?service=WMS&version=1.3.0&request=GetCapabilities",
    ]);
    const body = (await res.json()) as SourceRadar;
    expect(body).toMatchObject({
      source: "fmi",
      tileSize: 256,
      attribution: { text: "Finnish Meteorological Institute, CC BY 4.0" },
      expiresAt: new Date(FMI_RECORDED_AT.getTime() + RADAR_MAX_AGE).toISOString(),
    });
    expect(body.frames).toHaveLength(13);
    expect(body.frames.at(-1)!.urlTemplate).toContain("bbox={bbox-epsg-3857}&time=2026-12-15T13:50:00.000Z");
  });

  it("answers 502 for an FMI outage without falling back to LibreWXR", async () => {
    const { fetch, calls } = upstream(() => new Response("", { status: 503 }));
    const res = await createApp({ config, fetch, now: () => FMI_RECORDED_AT }).request("/api/radar?country=FI");

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "FMI isn't responding", source: "fmi" } satisfies ErrorBody);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("openwms.fmi.fi");
  });

  it("caches FMI and LibreWXR separately so a cached LibreWXR response is never served to Finland", async () => {
    const calls: string[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("openwms.fmi.fi")) return new Response(FMI_CAPABILITIES, { status: 200 });
      return new Response(WEATHER_MAPS, { status: 200 });
    };
    const app = createApp({ config, fetch, now: () => FMI_RECORDED_AT });

    const se = (await (await app.request("/api/radar?country=SE")).json()) as SourceRadar;
    const fi = (await (await app.request("/api/radar?country=FI")).json()) as SourceRadar;

    expect(se.source).toBe("librewxr");
    expect(fi.source).toBe("fmi");
    expect(calls).toHaveLength(2);
  });
});

describe("GET /api/radar: errors", () => {
  it.each([
    ["network failure", () => Promise.reject(new TypeError("fetch failed"))],
    ["unparseable response", () => new Response("<html>Maintenance</html>", { status: 200 })],
  ])("answers 502 with source on %s", async (_case, respond) => {
    const res = await createApp({ config, fetch: upstream(respond).fetch, now: () => RECORDED_AT }).request(
      "/api/radar?country=US",
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "LibreWXR isn't responding", source: "librewxr" } satisfies ErrorBody);
  });

  it("answers 500 without details on unexpected errors", async () => {
    const brokenCache = {
      get: async () => {
        throw new Error("disk failure");
      },
      put: async () => {},
      delete: async () => {},
    };
    const res = await createApp({ config, fetch: upstream().fetch, cache: brokenCache, now: () => RECORDED_AT }).request(
      "/api/radar?country=US",
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong" } satisfies ErrorBody);
  });
});
