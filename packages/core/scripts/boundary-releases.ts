import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BoundaryDataset } from "../src/boundaries/format.ts";
import { packBoundaryArchive, readBoundaryArchive } from "./boundary-archive.ts";
import { generateBoundaryFiles, type RegionBoundary } from "./boundary-files.ts";

export interface BoundarySource {
  url: string;
  retrieved: string;
  sha256: string;
}

export interface BoundaryPin extends BoundaryDataset {
  sha256: string;
  sources: BoundarySource[];
}

export interface BoundaryManifest {
  repository: string;
  datasets: BoundaryPin[];
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function archiveName({ id, version }: BoundaryDataset): string {
  return `${id}-${version}.tar`;
}

export function releaseTag({ id, version }: BoundaryDataset): string {
  return `boundaries-${id}-${version}`;
}

export function releaseUrl(repository: string, dataset: BoundaryDataset): string {
  return `https://github.com/${repository}/releases/download/${releaseTag(dataset)}/${archiveName(dataset)}`;
}

export function createBoundaryRelease({
  dataset,
  regions,
  sources,
  tilesPerDegree,
}: {
  dataset: BoundaryDataset;
  regions: RegionBoundary[];
  sources: BoundarySource[];
  tilesPerDegree?: number;
}): { archive: Uint8Array; pin: BoundaryPin } {
  const archive = packBoundaryArchive(generateBoundaryFiles({ dataset, regions, tilesPerDegree }));
  return { archive, pin: { ...dataset, sha256: sha256(archive), sources } };
}

export function parseManifest(json: string): BoundaryManifest {
  const manifest = JSON.parse(json) as BoundaryManifest;
  if (!/^[\w.-]+\/[\w.-]+$/.test(manifest.repository)) throw new Error("Boundary manifest has an invalid repository");
  for (const { id, version, sha256: checksum } of manifest.datasets) {
    if (![id, version].every((name) => /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(name))) {
      throw new Error(`Boundary manifest has an invalid dataset name: ${id} ${version}`);
    }
    if (!/^[0-9a-f]{64}$/.test(checksum)) throw new Error(`Boundary manifest has an invalid SHA-256 for ${id} ${version}`);
  }
  return manifest;
}

async function readIfPresent(file: string): Promise<Uint8Array | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function verifiedArchive(
  pin: BoundaryPin,
  { manifest, cacheDir, fetch }: { manifest: BoundaryManifest; cacheDir: string; fetch: typeof globalThis.fetch },
): Promise<Uint8Array> {
  const cachePath = path.join(cacheDir, archiveName(pin));
  const cached = await readIfPresent(cachePath);
  if (cached && sha256(cached) === pin.sha256) return cached;
  if (cached) console.warn(`${cachePath} doesn't match its pinned SHA-256, downloading it again`);

  const url = releaseUrl(manifest.repository, pin);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't download ${url}: HTTP ${response.status}`);
  const archive = new Uint8Array(await response.arrayBuffer());
  const actual = sha256(archive);
  if (actual !== pin.sha256) throw new Error(`${url} has SHA-256 ${actual}, but ${pin.sha256} is pinned`);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cachePath, archive);
  return archive;
}

async function holdsExactly(dir: string, files: ReadonlyMap<string, Uint8Array>): Promise<boolean> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  if (entries.filter((entry) => !entry.isDirectory()).length !== files.size) return false;
  for (const [name, bytes] of files) {
    const current = await readIfPresent(path.join(dir, name));
    if (!current || !Buffer.from(bytes).equals(current)) return false;
  }
  return true;
}

export async function prepareBoundaries({
  manifest,
  cacheDir,
  outDir,
  fetch,
}: {
  manifest: BoundaryManifest;
  cacheDir: string;
  outDir: string;
  fetch: typeof globalThis.fetch;
}): Promise<void> {
  const parent = path.dirname(path.resolve(outDir));
  if (!existsSync(parent)) throw new Error(`${parent} doesn't exist. Build the web app before packaging boundary files`);

  const files = new Map<string, Uint8Array>();
  for (const pin of manifest.datasets) {
    const archive = await verifiedArchive(pin, { manifest, cacheDir, fetch });
    for (const [name, bytes] of readBoundaryArchive(archive, pin)) files.set(name, bytes);
  }

  if (existsSync(outDir) && (await holdsExactly(outDir, files))) return;
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir);
  for (const [name, bytes] of files) {
    const target = path.join(outDir, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
}
