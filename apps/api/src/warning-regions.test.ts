import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metieRegionWarnings, metieWarnings, type FeedWarningsAdapter, type SourceWarning } from "@vindy/core";
import { generateBoundaryFiles, type RegionBoundary } from "../../../packages/core/scripts/boundary-files.ts";
import { countySamples } from "../../../packages/core/fixtures/boundaries/counties.ts";
import { crc32 } from "../../../packages/core/src/boundaries/format.ts";
import { createApp, type ErrorBody, type WarningsResponse } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const fixtures = new URL("../../../packages/core/fixtures/", import.meta.url);
const DONEGAL_FEED = readFileSync(new URL("metie-warnings/donegal.json", fixtures), "utf8");
const DURING_STORM = new Date("2025-01-24T16:05:54Z");
const AFTER_STORM = new Date("2025-01-25T09:00:00Z");

const extract = JSON.parse(readFileSync(new URL("boundaries/donegal-islands.geojson", fixtures), "utf8")) as {
  features: [{ geometry: { coordinates: RegionBoundary["components"] } }];
};
const DONEGAL: RegionBoundary = { code: "EI06", components: extract.features[0].geometry.coordinates };
const DATASET = metieWarnings.boundaries!;

const ISLAND = { country: "IE", lat: "54.995", lon: "-8.455" };
const SEA_NEXT_TO_ISLAND = { country: "IE", lat: "54.9968", lon: "-8.4584" };
const OUTSIDE_INDEX = { country: "IE", lat: "53.3498", lon: "-6.2603" };

const INLINE_WARNING: SourceWarning = {
  id: "inline",
  event: "Fog warning",
  level: "yellow",
  onset: "2025-01-24T12:00:00.000Z",
  issued: "2025-01-24T10:00:00.000Z",
  area: "Dublin Bay",
  web: "https://www.met.ie/warnings",
  polygons: [
    {
      outer: [
        [53, -7],
        [54, -7],
        [54, -6],
        [53, -6],
        [53, -7],
      ],
    },
  ],
};

function boundaryFiles(regions: RegionBoundary[] = [DONEGAL], dataset = DATASET) {
  return generateBoundaryFiles({ dataset, regions });
}

function setup({
  files = boundaryFiles(),
  feed = DONEGAL_FEED,
  now = DURING_STORM,
  cache = createMemoryCache(() => now),
  adapter,
}: {
  files?: Map<string, Uint8Array>;
  feed?: string;
  now?: Date;
  cache?: ReturnType<typeof createMemoryCache>;
  adapter?: FeedWarningsAdapter;
} = {}) {
  const feedRequests: string[] = [];
  const reads: string[] = [];
  const app = createApp({
    config,
    cache,
    now: () => now,
    fetch: async (input) => {
      feedRequests.push(String(input));
      return new Response(feed);
    },
    ...(adapter && { warningsAdapters: { metie: adapter } }),
    readBoundaryFile: async (path) => {
      reads.push(path);
      const bytes = files.get(path);
      if (!bytes) throw new Error(`No such file: ${path}`);
      return bytes;
    },
  });
  const request = (query: Record<string, string>) => app.request(`/api/warnings?${new URLSearchParams(query)}`);
  return {
    files,
    cache,
    feedRequests,
    reads,
    request,
    events: async (query: Record<string, string>) => {
      const res = await request(query);
      expect(res.status).toBe(200);
      return ((await res.json()) as WarningsResponse).warnings.map((warning) => warning.event);
    },
  };
}

function withExtraWarnings(extra: SourceWarning[]): FeedWarningsAdapter {
  const adapter = metieRegionWarnings(DATASET);
  return {
    ...adapter,
    async fetchWarnings(ctx) {
      const result = await adapter.fetchWarnings(ctx);
      return { ...result, warnings: [...result.warnings, ...extra] };
    },
  };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/warnings: region codes matched with boundary tiles", () => {
  it("gives a small island its county's warnings, and the sea just off it none, from one feed fetch and at most one tile each", async () => {
    const { request, events, feedRequests, reads } = setup();

    const island = await request(ISLAND);
    expect(island.status).toBe(200);
    expect(await island.json()).toEqual({
      source: "metie",
      fetchedAt: DURING_STORM.toISOString(),
      warnings: [
        {
          id: "2.49.0.1.372.0.250124141847.N_Norm000_Weather",
          event: "Wind warning for Donegal",
          level: "yellow",
          onset: "2025-01-24T16:00:00.000Z",
          ends: "2025-01-24T23:00:00.000Z",
          issued: "2025-01-24T14:18:47.000Z",
          area: "Donegal",
          description:
            "Storm Éowyn: Strong to near gale force westerly winds with further damaging gusts. Impacts: • Hazardous travelling conditions • Damage to already weakened structures • Fallen trees",
          web: "https://www.met.ie/warnings",
        },
        {
          id: "2.49.0.1.372.0.250124141847.N_Norm003_Weather",
          event: "Snow-Ice warning for Donegal",
          level: "yellow",
          onset: "2025-01-24T21:00:00.000Z",
          ends: "2025-01-25T09:00:00.000Z",
          issued: "2025-01-24T14:18:47.000Z",
          area: "Donegal",
          description: "Icy stretches and snow showers will lead to hazardous travelling conditions.",
          web: "https://www.met.ie/warnings",
        },
      ],
    } satisfies WarningsResponse);
    expect(reads).toHaveLength(2);

    expect(await events(SEA_NEXT_TO_ISLAND)).toEqual([]);
    expect(reads).toHaveLength(3);
    expect(feedRequests).toHaveLength(1);
  });

  it.each([
    ["just south of the 55° N tile edge", "54.9999", "-8.46"],
    ["just north of the 55° N tile edge", "55.0001", "-8.46"],
    ["just west of the 8.5° W tile edge", "54.80183", "-8.5001"],
    ["just east of the 8.5° W tile edge", "54.80183", "-8.4999"],
  ])("matches an island that crosses a tile edge at a point %s", async (_case, lat, lon) => {
    expect(await setup().events({ country: "IE", lat, lon })).toHaveLength(2);
  });

  it("includes the northernmost point of a Donegal island when its coastline touches a tile edge", async () => {
    const files = generateBoundaryFiles({ dataset: DATASET, regions: [DONEGAL], tilesPerDegree: 100 });
    expect(await setup({ files }).events({ country: "IE", lat: "55.37", lon: "-7.281849" })).toEqual([
      "Wind warning for Donegal",
      "Snow-Ice warning for Donegal",
    ]);
  });

  it("leaves out a place inside a hole of the county, and keeps the land around it", async () => {
    const square = (west: number, south: number, size: number): [number, number][] => [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ];
    const files = boundaryFiles([{ code: "EI06", components: [[square(-8.4, 54.6, 0.3), square(-8.3, 54.7, 0.1)]] }]);
    const { events } = setup({ files });
    expect(await events({ country: "IE", lat: "54.75", lon: "-8.25" })).toEqual([]);
    expect(await events({ country: "IE", lat: "54.65", lon: "-8.25" })).toHaveLength(2);
  });

  it("finds no region outside the indexed tiles, and still matches a polygon the feed supplies there", async () => {
    const { events } = setup({ adapter: withExtraWarnings([INLINE_WARNING]) });
    expect(await events(OUTSIDE_INDEX)).toEqual(["Fog warning"]);
  });

  it.each([
    ["have ended", { now: AFTER_STORM }],
    [
      "are replaced",
      {
        adapter: withExtraWarnings([
          {
            ...INLINE_WARNING,
            replaces: [
              "2.49.0.1.372.0.250124141847.N_Norm000_Weather",
              "2.49.0.1.372.0.250124141847.N_Norm003_Weather",
            ],
          },
        ]),
      },
    ],
  ])("answers without reading boundary files when all warnings with region codes %s", async (_case, options) => {
    const { events, reads } = setup({ files: new Map(), ...options });
    expect(await events(ISLAND)).toEqual([]);
    expect(reads).toEqual([]);
  });

  it("refetches the national feed after a boundary version change", async () => {
    const previous = { ...DATASET, version: "previous" };
    const before = setup({ adapter: metieRegionWarnings(previous), files: boundaryFiles([DONEGAL], previous) });
    expect(await before.events(ISLAND)).toHaveLength(2);
    const after = setup({ cache: before.cache, feed: "[]" });
    expect(await after.events(ISLAND)).toEqual([]);
    expect(after.reads).toEqual([]);
  });

  it("matches both Donegal and Leitrim on their shared border, and only one of them just to either side", async () => {
    const donegal: [number, number][] = [
      [-8.184949, 54.466129],
      [-8.185462, 54.466247],
      [-8.18538, 54.466704],
      [-8.184949, 54.466129],
    ];
    const leitrim: [number, number][] = [
      [-8.185462, 54.466247],
      [-8.184949, 54.466129],
      [-8.184589, 54.46609],
      [-8.184783, 54.465798],
      [-8.185462, 54.466247],
    ];
    const files = boundaryFiles([
      { code: "EI06", components: [[donegal]] },
      { code: "EI14", components: [[leitrim]] },
    ]);
    const [wind, snowIce] = JSON.parse(DONEGAL_FEED) as Record<string, unknown>[];
    const { events } = setup({ files, feed: JSON.stringify([wind, { ...snowIce, regions: ["EI14"] }]) });
    const at = (lat: string) => events({ country: "IE", lat, lon: "-8.1852055" });
    expect(await at("54.466188")).toEqual(["Wind warning for Donegal", "Snow-Ice warning for Donegal"]);
    expect(await at("54.466189")).toEqual(["Wind warning for Donegal"]);
    expect(await at("54.466187")).toEqual(["Snow-Ice warning for Donegal"]);
  });

  it("gives a nationwide warning to small islands across Ireland and leaves out the sea", async () => {
    const feed = readFileSync(new URL("metie-warnings/nationwide.json", fixtures), "utf8");
    const files = boundaryFiles([DONEGAL, ...countySamples]);
    const { request, events } = setup({ files, feed, now: new Date("2020-06-10T19:00:00Z") });
    const island = await request(ISLAND);
    expect(await island.json()).toMatchObject({
      warnings: [{ event: "Rain warning for Ireland", area: "Ireland", ends: "2020-06-11T13:00:00.000Z" }],
    });
    expect(await events({ country: "IE", lat: "51.50534", lon: "-9.67002" })).toEqual(["Rain warning for Ireland"]);
    expect(await events(SEA_NEXT_TO_ISLAND)).toEqual([]);
  });

  it("matches the county and its enclave on the hole's boundary, and only one of them just to either side", async () => {
    const hole: [number, number][] = [
      [-8.3, 54.7],
      [-8.1, 54.7],
      [-8.1, 54.9],
      [-8.3, 54.9],
      [-8.3, 54.7],
    ];
    const outer: [number, number][] = [
      [-8.4, 54.6],
      [-8.0, 54.6],
      [-8.0, 55.0],
      [-8.4, 55.0],
      [-8.4, 54.6],
    ];
    const files = boundaryFiles([
      { code: "EI06", components: [[outer, hole]] },
      { code: "EI04", components: [[hole]] },
    ]);
    const [wind, snowIce] = JSON.parse(DONEGAL_FEED) as Record<string, unknown>[];
    const { events } = setup({ files, feed: JSON.stringify([wind, { ...snowIce, regions: ["EI04"] }]) });
    const both = ["Wind warning for Donegal", "Snow-Ice warning for Donegal"];

    expect(await events({ country: "IE", lat: "54.7", lon: "-8.2" })).toEqual(both);
    expect(await events({ country: "IE", lat: "54.7", lon: "-8.3" })).toEqual(both);
    expect(await events({ country: "IE", lat: "54.700001", lon: "-8.2" })).toEqual(["Snow-Ice warning for Donegal"]);
    expect(await events({ country: "IE", lat: "54.699999", lon: "-8.2" })).toEqual(["Wind warning for Donegal"]);
  });
});

it.each([1.5, 256])("rejects %s tiles per degree before generating files that would miss Donegal", (tilesPerDegree) => {
  expect(() => generateBoundaryFiles({ dataset: DATASET, regions: [DONEGAL], tilesPerDegree })).toThrow(RangeError);
});

describe("GET /api/warnings: unusable boundary files", () => {
  const isIndex = (path: string) => path.endsWith("/index.bin");
  const isTile = (path: string) => !isIndex(path);
  const otherVersion = boundaryFiles([DONEGAL], { ...DATASET, version: "test-2" });
  const otherIndex = [...otherVersion].find(([path]) => isIndex(path))![1];

  function flipLastBit(bytes: Uint8Array) {
    const copy = bytes.slice();
    copy[copy.length - 1]! ^= 1;
    return copy;
  }

  function zeroTilesPerDegree(bytes: Uint8Array) {
    const copy = bytes.slice();
    const tilesPerDegreeOffset = 8 + DATASET.id.length + DATASET.version.length;
    const checksumOffset = copy.length - 4;
    copy[tilesPerDegreeOffset] = 0;
    new DataView(copy.buffer).setUint32(checksumOffset, crc32(copy.subarray(0, checksumOffset)), true);
    return copy;
  }

  it.each<[string, (path: string) => boolean, (bytes: Uint8Array) => Uint8Array | undefined]>([
    ["the index is missing", isIndex, () => undefined],
    ["the index is corrupt", isIndex, flipLastBit],
    ["the index records zero tiles per degree", isIndex, zeroTilesPerDegree],
    ["the index is from another version", isIndex, () => otherIndex],
    ["the required tile is missing", isTile, () => undefined],
    ["the required tile is corrupt", isTile, flipLastBit],
  ])("answers 502 instead of no warnings when %s, and recovers once it is readable", async (_case, broken, replace) => {
    const good = boundaryFiles();
    const files = new Map(good);
    for (const [path, bytes] of good) {
      if (!broken(path)) continue;
      const replacement = replace(bytes);
      if (replacement) files.set(path, replacement);
      else files.delete(path);
    }
    const { request, events } = setup({ files });

    const res = await request(ISLAND);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Met Éireann isn't responding", source: "metie" } satisfies ErrorBody);

    for (const [path, bytes] of good) files.set(path, bytes);
    expect(await events(ISLAND)).toHaveLength(2);
  });

  it("answers 502 when a warning's region code isn't in the boundary dataset", async () => {
    const files = boundaryFiles([{ ...DONEGAL, code: "EI99" }]);
    expect((await setup({ files }).request(OUTSIDE_INDEX)).status).toBe(502);
  });
});
