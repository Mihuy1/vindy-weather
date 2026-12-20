import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_METEOALARM_MAPPINGS,
  METEOALARM_COUNTRIES,
  METEOALARM_REGIONS_DATASET,
  meteoalarmRegionWarnings,
  type FeedWarningsAdapter,
  type WarningsSourceId,
} from "@vindy/core";
import { meteoalarmSamples } from "../../../packages/core/fixtures/boundaries/meteoalarm.ts";
import { generateBoundaryFiles, type RegionBoundary } from "../../../packages/core/scripts/boundary-files.ts";
import { createApp, type ErrorBody, type WarningsResponse } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const meteoalarmDir = new URL("../../../packages/core/fixtures/meteoalarm/", import.meta.url);
const AUSTRIA_FEED = readFileSync(new URL("atom-austria.xml", meteoalarmDir), "utf8");
const FRANCE_FEED = readFileSync(new URL("atom-france.xml", meteoalarmDir), "utf8");
const NETHERLANDS_FEED = readFileSync(new URL("atom-netherlands.xml", meteoalarmDir), "utf8");
const SWITZERLAND_FEED = readFileSync(new URL("atom-switzerland.xml", meteoalarmDir), "utf8");
const ESTONIA_FEED = readFileSync(new URL("atom-estonia.xml", meteoalarmDir), "utf8");

const FRANCE_AT = new Date("2026-12-16T14:20:00Z");
const AUSTRIA_AT = new Date("2026-12-14T12:00:00Z");

const SAMPLE_FILES = generateBoundaryFiles({
  dataset: METEOALARM_REGIONS_DATASET,
  regions: meteoalarmSamples,
});

function setup({
  feed,
  now = FRANCE_AT,
  files = SAMPLE_FILES,
  cache = createMemoryCache(() => now),
  warningsAdapters,
}: {
  feed: string;
  now?: Date;
  files?: Map<string, Uint8Array>;
  cache?: ReturnType<typeof createMemoryCache>;
  warningsAdapters?: Partial<Record<WarningsSourceId, FeedWarningsAdapter>>;
}) {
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
    ...(warningsAdapters && { warningsAdapters }),
    readBoundaryFile: async (path) => {
      reads.push(path);
      const bytes = files.get(path);
      if (!bytes) throw new Error(`No such boundary file: ${path}`);
      return bytes;
    },
  });
  const request = (query: Record<string, string>) => app.request(`/api/warnings?${new URLSearchParams(query)}`);
  return {
    cache,
    feedRequests,
    reads,
    request,
    areas: async (query: Record<string, string>) => {
      const res = await request(query);
      expect(res.status).toBe(200);
      return ((await res.json()) as WarningsResponse).warnings.map((w) => w.area);
    },
  };
}

function entriesEdited(xml: string, edit: (entry: string) => string): string {
  return xml.replace(/<entry>[\s\S]*?<\/entry>/g, edit);
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/warnings: MeteoAlarm boundary tiles", () => {
  it("matches Graz and Graz-Umgebung on opposite sides of the enclave and both on the hole edge, reading at most one tile per place", async () => {
    const feed = entriesEdited(AUSTRIA_FEED, (entry) => {
      if (entry.includes("<value>AT612</value>")) {
        return entry.replace("AT612", "AT606").replaceAll("Liezen", "Graz-Umgebung");
      }
      if (entry.includes("<value>AT621</value>")) {
        return entry
          .replace("AT621", "AT601")
          .replaceAll("Bruck-Mürzzuschlag", "Graz")
          .replace("<cap:event>Snow-Icewarning</cap:event>", "<cap:event>Wind warning</cap:event>");
      }
      return entry;
    });
    const { areas, reads, feedRequests } = setup({ feed, now: AUSTRIA_AT });

    expect(await areas({ country: "AT", lat: "47.07", lon: "15.44" })).toEqual(["Graz"]);
    expect(reads).toHaveLength(2);
    expect(await areas({ country: "AT", lat: "47.0", lon: "15.41" })).toEqual(["Graz-Umgebung"]);
    expect(reads).toHaveLength(3);
    expect(await areas({ country: "AT", lat: "47.02150675820557", lon: "15.455786345035108" })).toEqual([
      "Graz-Umgebung",
      "Graz",
    ]);
    expect(reads).toHaveLength(4);
    expect(feedRequests).toHaveLength(1);
  });

  it("matches both overlapping regions in Paris and only the broader region outside Paris", async () => {
    const feed = entriesEdited(FRANCE_FEED, (entry) => {
      if (entry.includes("<value>FR813</value>")) {
        return entry
          .replace("<valueName>NUTS3</valueName>", "<valueName>EMMA_ID</valueName>")
          .replace("<value>FR813</value>", "<value>FR067</value>")
          .replaceAll(">Hérault<", ">Paris et Petite Ceinture<");
      }
      if (entry.includes("<value>FR812</value>")) {
        return entry
          .replace("<valueName>NUTS3</valueName>", "<valueName>EMMA_ID</valueName>")
          .replace("<value>FR812</value>", "<value>FR101</value>")
          .replaceAll(">Gard<", ">Paris<")
          .replace("<cap:event>Moderate thunderstorm warning</cap:event>", "<cap:event>Wind warning</cap:event>")
          .replace("<cap:event>Moderate rain-flood warning</cap:event>", "<cap:event>Flood warning</cap:event>");
      }
      return entry;
    });
    const { areas } = setup({ feed });

    expect(await areas({ country: "FR", lat: "48.8566", lon: "2.3522" })).toEqual([
      "Paris et Petite Ceinture",
      "Paris",
      "Paris et Petite Ceinture",
      "Paris",
    ]);
    expect(await areas({ country: "FR", lat: "48.9362", lon: "2.3574" })).toEqual([
      "Paris et Petite Ceinture",
      "Paris et Petite Ceinture",
    ]);
  });

  it("matches a small Croatian island below the former simplification threshold and leaves out the sea beside it", async () => {
    const feed = AUSTRIA_FEED
      .replace("AT612", "HR023")
      .replaceAll("Liezen", "Zadarska županija");
    const { request, areas, reads } = setup({ feed, now: AUSTRIA_AT });

    const island = await request({ country: "HR", lat: "43.823235", lon: "15.5137" });
    expect(island.status).toBe(200);
    expect(await island.json()).toMatchObject({
      source: "meteoalarm-hr",
      warnings: [{ area: "Zadarska županija" }],
    });
    expect(reads).toHaveLength(2);
    expect(await areas({ country: "HR", lat: "43.8245", lon: "15.5137" })).toEqual([]);
    expect(reads).toHaveLength(3);
  });

  it("handles mixed polygon and region-code feeds without reading tiles when only polygons apply, and reads one tile when a region code remains", async () => {
    const polygonsOnly = NETHERLANDS_FEED.replaceAll("NL810", "NL007");
    const polyOnly = setup({ feed: polygonsOnly, files: new Map() });
    expect(await polyOnly.areas({ country: "NL", lat: "52.75", lon: "5.4" })).toEqual(["IJsselmeer"]);
    expect(polyOnly.reads).toEqual([]);

    const mixed = entriesEdited(NETHERLANDS_FEED.replaceAll("NL810", "NL999").replaceAll("NL811", "NL008"), (entry) =>
      entry.includes("<cap:polygon") && entry.includes("<cap:areaDesc>Marken<") ? "" : entry,
    );
    const { areas, reads } = setup({ feed: mixed });
    expect(await areas({ country: "NL", lat: "52.75", lon: "5.4" })).toEqual(["IJsselmeer"]);
    expect(reads).toHaveLength(2);
    expect(await areas({ country: "NL", lat: "52.55", lon: "5.6" })).toEqual(["Marken"]);
    expect(reads).toHaveLength(3);
  });

  it("answers 502 when a required MeteoAlarm boundary tile is missing or corrupt", async () => {
    const withoutTile = new Map([...SAMPLE_FILES].filter(([path]) => !path.endsWith("/87_7.bin")));
    const missing = await setup({ feed: FRANCE_FEED, files: withoutTile }).request({
      country: "FR",
      lat: "43.61",
      lon: "3.88",
    });
    expect(missing.status).toBe(502);
    expect(await missing.json()).toEqual({ error: "Météo-France isn't responding", source: "meteoalarm-fr" } satisfies ErrorBody);

    const corrupt = new Map(SAMPLE_FILES);
    const tile = corrupt.get("meteoalarm-regions/1/87_7.bin")!.slice();
    tile[tile.length - 1]! ^= 1;
    corrupt.set("meteoalarm-regions/1/87_7.bin", tile);
    const damaged = await setup({ feed: FRANCE_FEED, files: corrupt }).request({
      country: "FR",
      lat: "43.61",
      lon: "3.88",
    });
    expect(damaged.status).toBe(502);
  });

  it("never reads tiles for polygon-only countries and shares Switzerland's cached feed with Liechtenstein", async () => {
    const harjuEntries = (ESTONIA_FEED.match(/<entry>[\s\S]*?<\/entry>/g) ?? [])
      .filter((entry) => entry.includes("<cap:areaDesc>Harju county</cap:areaDesc>"))
      .map((entry) => entry.replaceAll("Harju county", "Zurich"));
    const feed = SWITZERLAND_FEED.replace("</feed>", `${harjuEntries.join("\n")}</feed>`);
    const { request, reads, feedRequests } = setup({
      feed,
      now: new Date("2026-12-16T14:12:46Z"),
      files: new Map(),
    });

    const switzerland = await request({ country: "CH", lat: "59.437", lon: "24.7536" });
    const liechtenstein = await request({ country: "LI", lat: "59.437", lon: "24.7536" });
    expect(switzerland.status).toBe(200);
    expect(liechtenstein.status).toBe(200);
    expect(await switzerland.json()).toMatchObject({ source: "meteoalarm-ch", warnings: [{ area: "Zurich" }] });
    expect(await liechtenstein.json()).toMatchObject({ source: "meteoalarm-li", warnings: [{ area: "Zurich" }] });
    expect(feedRequests).toEqual(["https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-switzerland"]);
    expect(reads).toEqual([]);

    const codeOnly = setup({ feed: FRANCE_FEED, files: SAMPLE_FILES });
    const rejected = await codeOnly.request({ country: "CH", lat: "43.61", lon: "3.88" });
    expect(rejected.status).toBe(502);
    expect(codeOnly.reads).toEqual([]);
  });

  it("invalidates the shared French feed cache when the dataset version or an alias mapping changes", async () => {
    const frCountry = METEOALARM_COUNTRIES.find(({ country }) => country === "FR")!;
    const mcCountry = METEOALARM_COUNTRIES.find(({ country }) => country === "MC")!;
    const cache = createMemoryCache(() => FRANCE_AT);

    const first = setup({ feed: FRANCE_FEED, cache });
    expect(await first.areas({ country: "FR", lat: "43.61", lon: "3.88" })).toContain("Hérault");

    const updatedDataset = { ...METEOALARM_REGIONS_DATASET, version: "2" };
    const updatedFiles = generateBoundaryFiles({ dataset: updatedDataset, regions: meteoalarmSamples as RegionBoundary[] });
    const byDataset = setup({
      feed: FRANCE_FEED.replaceAll("FR813", "FR812"),
      cache,
      files: updatedFiles,
      warningsAdapters: {
        "meteoalarm-fr": meteoalarmRegionWarnings(frCountry, updatedDataset),
        "meteoalarm-mc": meteoalarmRegionWarnings(mcCountry, updatedDataset),
      },
    });
    expect(await byDataset.areas({ country: "FR", lat: "43.61", lon: "3.88" })).toEqual([]);
    expect(await byDataset.areas({ country: "MC", lat: "43.7384", lon: "7.4246" })).toEqual([]);
    expect(byDataset.feedRequests).toHaveLength(1);

    const remappedAliases = new Map(DEFAULT_METEOALARM_MAPPINGS.aliases);
    remappedAliases.set("NUTS3:FR813", "FR029");
    const remapped = { codes: DEFAULT_METEOALARM_MAPPINGS.codes, aliases: remappedAliases };
    const byAlias = setup({
      feed: FRANCE_FEED,
      cache,
      warningsAdapters: {
        "meteoalarm-fr": meteoalarmRegionWarnings(frCountry, METEOALARM_REGIONS_DATASET, remapped),
        "meteoalarm-mc": meteoalarmRegionWarnings(mcCountry, METEOALARM_REGIONS_DATASET, remapped),
      },
    });
    expect(await byAlias.areas({ country: "MC", lat: "43.7384", lon: "7.4246" })).toContain("Hérault");
    expect(byAlias.feedRequests).toHaveLength(1);
  });
});
