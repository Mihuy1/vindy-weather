import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import source from "../fixtures/boundaries/donegal-islands.source.json" with { type: "json" };
import { createRegionLookup } from "../src/boundaries/lookup.ts";
import { packBoundaryArchive, readBoundaryArchive } from "./boundary-archive.ts";
import { generateBoundaryFiles, type RegionBoundary } from "./boundary-files.ts";
import { verifyReviewedSelfIntersections } from "./generate-meteoalarm.ts";
import {
  archiveName,
  createBoundaryRelease,
  parseManifest,
  prepareBoundaries,
  releaseTag,
  releaseUrl,
  sha256,
} from "./boundary-releases.ts";

const fixture = fileURLToPath(new URL("../fixtures/boundaries/donegal-islands.geojson", import.meta.url));
const extract = JSON.parse(readFileSync(fixture, "utf8")) as {
  features: [{ geometry: { coordinates: RegionBoundary["components"] } }];
};
const islands = extract.features[0].geometry.coordinates;
const ISLAND = { lat: 54.995, lon: -8.455 };
const repository = "example/weather";

function release(version: string, components = islands, id = "ie-counties", code = "EI06") {
  return createBoundaryRelease({
    dataset: { id, version },
    regions: [{ code, components }],
    sources: [source],
  });
}

const complete = release("2");
const otherIslands = islands.filter((_, index) => index !== 1);
const withoutIsland = release("1", otherIslands);

let root: string;
let cacheDir: string;
let outDir: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "vindy-boundaries-"));
  cacheDir = path.join(root, "cache");
  outDir = path.join(root, "boundaries");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

function published(...releases: { archive: Uint8Array; pin: typeof complete.pin }[]): typeof fetch {
  const assets = new Map(releases.map(({ archive, pin }) => [releaseUrl(repository, pin), archive]));
  return async (input) => {
    const archive = assets.get(String(input));
    return archive ? new Response(new Uint8Array(archive)) : new Response("Not Found", { status: 404 });
  };
}

const offline: typeof fetch = async () => {
  throw new TypeError("fetch failed");
};

function prepare({ pin }: { pin: typeof complete.pin }, fetch: typeof globalThis.fetch) {
  return prepareBoundaries({ manifest: { repository, datasets: [pin] }, cacheDir, outDir, fetch });
}

function regionsOnIsland(version: string) {
  const regionsAt = createRegionLookup((file) => readFile(path.join(outDir, file)));
  return regionsAt({ id: "ie-counties", version }, ISLAND);
}

describe("preparing boundary files for a deployment", () => {
  it("builds and rebuilds separate datasets whose names contain hyphens", async () => {
    const first = release("1", islands, "a-b");
    const second = release("b-1", islands, "a", "second");
    const manifest = { repository, datasets: [first.pin, second.pin] };
    const assertBothDatasets = async () => {
      const regionsAt = createRegionLookup((file) => readFile(path.join(outDir, file)));
      expect([...(await regionsAt(first.pin, ISLAND))]).toEqual(["EI06"]);
      expect([...(await regionsAt(second.pin, ISLAND))]).toEqual(["second"]);
    };

    await prepareBoundaries({ manifest, cacheDir, outDir, fetch: published(first, second) });
    await assertBothDatasets();
    await rm(outDir, { recursive: true });
    await prepareBoundaries({ manifest, cacheDir, outDir, fetch: offline });
    await assertBothDatasets();
    expect(releaseTag(first.pin)).not.toBe(releaseTag(second.pin));
  });

  it("replaces a corrupt cached archive with the published one", async () => {
    await prepare(complete, published(complete));
    await writeFile(path.join(cacheDir, archiveName(complete.pin)), "corrupt");
    await rm(outDir, { recursive: true });

    await prepare(complete, published(complete));
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);
    await prepare(complete, offline);
  });

  it("repairs a damaged output from the cached archive", async () => {
    await prepare(complete, published(complete));
    await writeFile(path.join(outDir, "ie-counties/2/109_-17.bin"), "damaged");

    await prepare(complete, offline);
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);
  });

  it("rolls back to an earlier pin, leaving only that version's files", async () => {
    await prepare(withoutIsland, published(withoutIsland));
    await prepare(complete, published(complete));
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);

    await prepare(withoutIsland, offline);
    expect([...(await regionsOnIsland("1"))]).toEqual([]);
    expect(await readdir(path.join(outDir, "ie-counties"))).toEqual(["1"]);
  });

  it("keeps the previous deployment when a later dataset in a refresh fails verification", async () => {
    await prepare(complete, published(complete));
    const missing = release("1", islands, "another-dataset");
    const manifest = { repository, datasets: [withoutIsland.pin, missing.pin] };

    await expect(prepareBoundaries({ manifest, cacheDir, outDir, fetch: published(withoutIsland) }))
      .rejects.toThrow(/HTTP 404/);
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);
    expect(await readdir(outDir)).toEqual(["ie-counties"]);
    expect(await readdir(path.join(outDir, "ie-counties"))).toEqual(["2"]);
    expect((await readdir(root)).sort()).toEqual(["boundaries", "cache"]);
  });

  it("restores the previous deployment when the filesystem fails to install the verified output", async () => {
    await prepare(complete, published(complete));
    const manifest = path.join(root, "manifest.json");
    const preload = path.join(root, "unavailable-filesystem.mjs");
    await writeFile(manifest, JSON.stringify({ repository, datasets: [withoutIsland.pin] }));
    await writeFile(path.join(cacheDir, archiveName(withoutIsland.pin)), withoutIsland.archive);
    await writeFile(preload, `
      import fs from "node:fs/promises";
      import { syncBuiltinESMExports } from "node:module";
      const { rename } = fs;
      let failed = false;
      fs.rename = async (from, to) => {
        if (to === process.argv[2] && !failed) {
          failed = true;
          throw Object.assign(new Error("Cannot install boundary output"), { code: "EIO" });
        }
        return rename(from, to);
      };
      syncBuiltinESMExports();
    `);

    expect(() => execFileSync(process.execPath, [
      "--import", preload, fileURLToPath(new URL("./prepare-boundaries.ts", import.meta.url)),
      outDir, "--manifest", manifest, "--cache", cacheDir,
    ], { stdio: "pipe" })).toThrow(/Cannot install boundary output/);
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);
    expect(await readdir(path.join(outDir, "ie-counties"))).toEqual(["2"]);
    expect((await readdir(root)).sort()).toEqual(["boundaries", "cache", "manifest.json", "unavailable-filesystem.mjs"]);
  });

  it.each([
    ["isn't published", published(), /HTTP 404/],
    [
      "doesn't match its checksum",
      published({ pin: complete.pin, archive: release("2", otherIslands).archive }),
      /SHA-256/,
    ],
  ])("fails without packaging anything when the pinned archive %s", async (_case, fetch, message) => {
    await expect(prepare(complete, fetch)).rejects.toThrow(message);
    expect(await readdir(root)).not.toContain("boundaries");
  });

  it("fails when the folder it packages into hasn't been built", async () => {
    outDir = path.join(root, "web/dist/boundaries");
    await expect(prepare(complete, published(complete))).rejects.toThrow(/build/i);
  });
});

describe("reading a boundary manifest", () => {
  it.each([
    ["a non-array dataset list", "", /datasets/],
    ["duplicate dataset IDs", [complete.pin, withoutIsland.pin], /duplicate/],
    ["a non-string version", [{ ...complete.pin, version: 2 }], /dataset name/],
    ["an empty source list", [{ ...complete.pin, sources: [] }], /source/],
    ["a relative source URL", [{ ...complete.pin, sources: [{ ...source, url: "/counties" }] }], /URL/],
    ["an impossible retrieval date", [{ ...complete.pin, sources: [{ ...source, retrieved: "2026-02-29" }] }], /date/],
    ["a malformed source SHA-256", [{ ...complete.pin, sources: [{ ...source, sha256: "unknown" }] }], /SHA-256/],
  ])("rejects %s", (_case, datasets, message) => {
    expect(() => parseManifest(JSON.stringify({ repository, datasets }))).toThrow(message);
  });
});

it("refuses to repack an active or cached version with different contents through the CLI", async () => {
  const manifest = path.join(root, "manifest.json");
  await writeFile(manifest, JSON.stringify({ repository, datasets: [] }));
  const pack = (version: string, tilesPerDegree: string) => execFileSync(process.execPath, [
    fileURLToPath(new URL("./pack-boundaries.ts", import.meta.url)),
    "--id", "ie-counties", "--version", version, "--tiles-per-degree", tilesPerDegree,
    "--source", fixture, "--source-url", source.url, "--retrieved", source.retrieved, "--code-property", "ENGLISH",
    "--manifest", manifest, "--cache", cacheDir,
  ], { stdio: "pipe" });

  pack("1", "2");
  const archive = path.join(cacheDir, archiveName({ id: "ie-counties", version: "1" }));
  const original = await readFile(archive);
  await rm(archive);
  expect(() => pack("1", "4")).toThrow(/Use a new version/);
  pack("1", "2");
  pack("2", "2");
  expect(() => pack("1", "4")).toThrow(/Use a new version/);
  expect(await readFile(archive)).toEqual(original);
  expect(parseManifest(await readFile(manifest, "utf8")).datasets.map(({ version }) => version)).toEqual(["2"]);
});

describe("boundary archives that match their checksum but can't be used", () => {
  const files = generateBoundaryFiles({
    dataset: { id: "ie-counties", version: "2" },
    regions: [{ code: "EI06", components: islands }],
  });
  const corruptTile = new Map(
    [...files].map(([file, bytes]) => [file, file.endsWith("109_-17.bin") ? bytes.with(-1, bytes.at(-1)! ^ 1) : bytes]),
  );
  const symlink = packBoundaryArchive(files);
  symlink[156] = "2".charCodeAt(0);

  it.each([
    ["a path outside the dataset", packBoundaryArchive(new Map([...files, ["../../evil.bin", new Uint8Array(1)]]))],
    ["a corrupt tile", packBoundaryArchive(corruptTile)],
    ["a symbolic link", symlink],
    ["another version's files", withoutIsland.archive],
  ])("are refused for %s", async (_case, archive) => {
    const pin = { ...complete.pin, sha256: sha256(archive) };
    await expect(prepare({ pin }, published({ pin, archive }))).rejects.toThrow();
    expect(await readdir(root)).not.toContain("boundaries");
  });
});

it("packs the same files into the same archive in any order", () => {
  const files = readBoundaryArchive(complete.archive, complete.pin);
  expect(sha256(packBoundaryArchive(new Map([...files].reverse())))).toBe(complete.pin.sha256);
});

it("stops MeteoAlarm generation when a hole lies inside another hole", () => {
  const square = (from: number, to: number): RegionBoundary["components"][number][number] =>
    [[from, from], [to, from], [to, to], [from, to], [from, from]];
  const region = (...holes: RegionBoundary["components"][number]): RegionBoundary =>
    ({ code: "XX001", components: [[square(0, 9), ...holes]] });

  expect(verifyReviewedSelfIntersections([region(square(1, 3), square(4, 5))], [])).toEqual([]);
  for (const holes of [[square(1, 6), square(2, 3)], [square(2, 3), square(1, 6)]]) {
    expect(() => verifyReviewedSelfIntersections([region(...holes)], [])).toThrow(/holes 1-2/);
  }
});

it("stops MeteoAlarm generation when an unreviewed or changed self-intersecting component appears", () => {
  const bowtie: RegionBoundary = {
    code: "XX001",
    components: [
      [
        [
          [0, 0],
          [2, 2],
          [2, 0],
          [0, 2],
          [0, 0],
        ],
      ],
    ],
  };
  expect(() => verifyReviewedSelfIntersections([bowtie], [])).toThrow(/XX001 component 0/);
  const digest = sha256(new TextEncoder().encode(JSON.stringify(bowtie.components[0])));
  expect(
    verifyReviewedSelfIntersections([bowtie], [{ code: "XX001", componentIndex: 0, sha256: digest, reason: "reviewed" }]),
  ).toHaveLength(1);
  expect(() =>
    verifyReviewedSelfIntersections([bowtie], [{ code: "XX001", componentIndex: 0, sha256: "0".repeat(64), reason: "stale" }]),
  ).toThrow(/XX001 component 0/);
});
