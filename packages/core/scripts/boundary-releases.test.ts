import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRegionLookup } from "../src/boundaries/lookup.ts";
import { packBoundaryArchive, readBoundaryArchive } from "./boundary-archive.ts";
import { generateBoundaryFiles, type RegionBoundary } from "./boundary-files.ts";
import { archiveName, createBoundaryRelease, prepareBoundaries, releaseUrl, sha256 } from "./boundary-releases.ts";

const extract = JSON.parse(
  readFileSync(new URL("../fixtures/boundaries/donegal-islands.geojson", import.meta.url), "utf8"),
) as { features: [{ geometry: { coordinates: RegionBoundary["components"] } }] };
const islands = extract.features[0].geometry.coordinates;
const ISLAND = { lat: 54.995, lon: -8.455 };
const repository = "example/weather";

function release(version: string, components = islands) {
  return createBoundaryRelease({
    dataset: { id: "ie-counties", version },
    regions: [{ code: "EI06", components }],
    sources: [],
  });
}

const complete = release("2");
const withoutIsland = release("1", islands.filter((_, index) => index !== 1));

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
  it("downloads the pinned release once, then rebuilds a cleaned output offline", async () => {
    await prepare(complete, published(complete));
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);

    await rm(outDir, { recursive: true });
    await prepare(complete, offline);
    expect([...(await regionsOnIsland("2"))]).toEqual(["EI06"]);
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

  it.each([
    ["isn't published", published(), /HTTP 404/],
    [
      "doesn't match its checksum",
      published({ pin: complete.pin, archive: withoutIsland.archive }),
      /SHA-256/,
    ],
  ])("fails without packaging anything when the pinned archive %s", async (_case, fetch, message) => {
    await expect(prepare(complete, fetch)).rejects.toThrow(message);
    expect(await readdir(root)).not.toContain("boundaries");
    await expect(prepare(complete, offline)).rejects.toThrow();
  });

  it("fails when the folder it packages into hasn't been built", async () => {
    outDir = path.join(root, "web/dist/boundaries");
    await expect(prepare(complete, published(complete))).rejects.toThrow(/build/i);
  });
});

describe("boundary archives that match their checksum but can't be used", () => {
  const files = generateBoundaryFiles({
    dataset: { id: "ie-counties", version: "2" },
    regions: [{ code: "EI06", components: islands }],
  });
  const withoutTile = new Map([...files].filter(([file]) => !file.endsWith("109_-17.bin")));
  const symlink = packBoundaryArchive(files);
  symlink[156] = "2".charCodeAt(0);

  it.each([
    ["a path outside the dataset", packBoundaryArchive(new Map([...files, ["../../evil.bin", new Uint8Array(1)]]))],
    ["a missing tile", packBoundaryArchive(withoutTile)],
    ["a symbolic link", symlink],
    ["another version's files", withoutIsland.archive],
    ["a truncated file", packBoundaryArchive(files).subarray(0, 700)],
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
