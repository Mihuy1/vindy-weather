import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metieRegionWarnings, metieWarnings, type FeedWarningsAdapter, type SourceWarning } from "@vindy/core";
import { generateBoundaryFiles, type RegionBoundary } from "../../../packages/core/scripts/boundary-files.ts";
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
const DATASET = { id: "ie-counties", version: "test-1" };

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
  adapter = metieRegionWarnings(DATASET),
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
    warningsAdapters: { metie: adapter },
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

  it("gives the island its warnings while a feed cached with simplified polygons is still fresh", async () => {
    const before = setup({ adapter: metieWarnings });
    expect(await before.events(ISLAND)).toEqual([]);
    expect(await setup({ cache: before.cache }).events(ISLAND)).toHaveLength(2);
  });

  it("matches generated tiles on shared edges, vertices, enclave hole boundaries, overlaps and self-intersections without snapping", async () => {
    const ring = (coords: [number, number][]): [number, number][] => [...coords, coords[0]!];
    const files = boundaryFiles([
      {
        code: "EI06",
        components: [
          [
            ring([
              [-8.4, 54.6],
              [-8.0, 54.6],
              [-8.0, 55.0],
              [-8.4, 55.0],
            ]),
            ring([
              [-8.1, 54.9],
              [-8.1, 54.7],
              [-8.3, 54.7],
              [-8.3, 54.9],
            ]),
          ],
        ],
      },
      {
        code: "EI07",
        components: [
          [
            ring([
              [-8.0, 54.6],
              [-8.0, 55.0],
              [-7.6, 55.0],
              [-7.6, 54.6],
            ]),
          ],
        ],
      },
      {
        code: "EI04",
        components: [
          [
            ring([
              [-8.3, 54.7],
              [-8.1, 54.7],
              [-8.1, 54.9],
              [-8.3, 54.9],
            ]),
          ],
        ],
      },
      {
        code: "EI11",
        components: [
          [
            ring([
              [-8.35, 54.62],
              [-7.85, 54.62],
              [-7.85, 54.68],
              [-8.35, 54.68],
            ]),
          ],
        ],
      },
      {
        code: "EI12",
        components: [
          [
            ring([
              [-7.5, 54.6],
              [-7.1, 54.6],
              [-7.5, 55.0],
              [-7.1, 55.0],
            ]),
          ],
        ],
      },
    ]);
    const feed = JSON.stringify([
      {
        id: 1,
        capId: "w-outer",
        type: "Wind",
        headline: "Wind warning",
        level: "Yellow",
        status: "Warning",
        onset: "2025-01-24T16:00:00Z",
        expiry: "2025-01-24T23:00:00Z",
        issued: "2025-01-24T14:00:00Z",
        description: "Outer area.",
        regions: ["EI06"],
      },
      {
        id: 2,
        capId: "w-east",
        type: "Snow",
        headline: "Snow warning",
        level: "Orange",
        status: "Warning",
        onset: "2025-01-24T16:00:00Z",
        expiry: "2025-01-24T23:00:00Z",
        issued: "2025-01-24T14:00:00Z",
        description: "East area.",
        regions: ["EI07"],
      },
      {
        id: 3,
        capId: "w-enclave",
        type: "Fog",
        headline: "Fog warning",
        level: "Yellow",
        status: "Warning",
        onset: "2025-01-24T16:00:00Z",
        expiry: "2025-01-24T23:00:00Z",
        issued: "2025-01-24T14:00:00Z",
        description: "Enclave area.",
        regions: ["EI04"],
      },
      {
        id: 4,
        capId: "w-overlap",
        type: "Rain",
        headline: "Rain warning",
        level: "Red",
        status: "Warning",
        onset: "2025-01-24T16:00:00Z",
        expiry: "2025-01-24T23:00:00Z",
        issued: "2025-01-24T14:00:00Z",
        description: "Overlapping band.",
        regions: ["EI11"],
      },
      {
        id: 5,
        capId: "w-bowtie",
        type: "Ice",
        headline: "Ice warning",
        level: "Yellow",
        status: "Warning",
        onset: "2025-01-24T16:00:00Z",
        expiry: "2025-01-24T23:00:00Z",
        issued: "2025-01-24T14:00:00Z",
        description: "Self-intersecting area.",
        regions: ["EI12"],
      },
    ]);
    const { events } = setup({ files, feed });

    expect(await events({ country: "IE", lat: "54.8", lon: "-8.0" })).toEqual(["Snow warning", "Wind warning"]);
    expect(await events({ country: "IE", lat: "55.0", lon: "-8.0" })).toEqual(["Snow warning", "Wind warning"]);
    expect(await events({ country: "IE", lat: "54.8", lon: "-8.000001" })).toEqual(["Wind warning"]);
    expect(await events({ country: "IE", lat: "54.8", lon: "-7.999999" })).toEqual(["Snow warning"]);

    expect(await events({ country: "IE", lat: "54.8", lon: "-8.2" })).toEqual(["Fog warning"]);
    expect(await events({ country: "IE", lat: "54.7", lon: "-8.2" })).toEqual(["Wind warning", "Fog warning"]);
    expect(await events({ country: "IE", lat: "54.700001", lon: "-8.2" })).toEqual(["Fog warning"]);
    expect(await events({ country: "IE", lat: "54.699999", lon: "-8.2" })).toEqual(["Wind warning"]);

    expect(await events({ country: "IE", lat: "54.65", lon: "-8.0" })).toEqual([
      "Rain warning",
      "Snow warning",
      "Wind warning",
    ]);

    expect(await events({ country: "IE", lat: "54.65", lon: "-7.3" })).toEqual(["Ice warning"]);
    expect(await events({ country: "IE", lat: "54.8", lon: "-7.3" })).toEqual(["Ice warning"]);
    expect(await events({ country: "IE", lat: "54.8", lon: "-7.300001" })).toEqual([]);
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
