import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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
  return `${id}_${version}.tar`;
}

export function releaseTag({ id, version }: BoundaryDataset): string {
  return `boundaries-${id}_${version}`;
}

export function releaseUrl(repository: string, dataset: BoundaryDataset): string {
  return `https://github.com/${repository}/releases/download/${releaseTag(dataset)}/${archiveName(dataset)}`;
}

interface BoundaryReleaseInput {
  dataset: BoundaryDataset;
  regions: RegionBoundary[];
  sources: BoundarySource[];
  tilesPerDegree?: number;
}

export function createBoundaryRelease({
  dataset,
  regions,
  sources,
  tilesPerDegree,
}: BoundaryReleaseInput): { archive: Uint8Array; pin: BoundaryPin } {
  const archive = packBoundaryArchive(generateBoundaryFiles({ dataset, regions, tilesPerDegree }));
  return { archive, pin: { ...dataset, sha256: sha256(archive), sources } };
}

const DATASET_NAME = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const SHA256 = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value);
}

function parseSource(source: unknown): BoundarySource {
  if (!isRecord(source)) throw new Error("Boundary manifest has an invalid source");
  const { url, retrieved, sha256: checksum } = source;
  if (!matches(url, /^https?:\/\/[^/\s]\S*$/i) || !URL.canParse(url)) {
    throw new Error("Boundary manifest has an invalid source URL");
  }
  if (!matches(retrieved, /^\d{4}-\d{2}-\d{2}$/) || new Date(retrieved).toJSON()?.slice(0, 10) !== retrieved) {
    throw new Error("Boundary manifest has an invalid source retrieval date");
  }
  if (!matches(checksum, SHA256)) throw new Error("Boundary manifest has an invalid source SHA-256");
  return { url, retrieved, sha256: checksum };
}

export function parseManifest(json: string): BoundaryManifest {
  const manifest: unknown = JSON.parse(json);
  if (!isRecord(manifest) || !matches(manifest.repository, /^[a-z\d]+(?:-[a-z\d]+)*\/(?!\.{1,2}$)[\w.-]+$/i)) {
    throw new Error("Boundary manifest has an invalid repository");
  }
  if (!Array.isArray(manifest.datasets)) throw new Error("Boundary manifest must have a datasets array");
  const ids = new Set<string>();
  const datasets = manifest.datasets.map((dataset: unknown): BoundaryPin => {
    if (!isRecord(dataset)) throw new Error("Boundary manifest has an invalid dataset");
    const { id, version, sha256: checksum, sources } = dataset;
    if (!matches(id, DATASET_NAME) || !matches(version, DATASET_NAME)) {
      throw new Error("Boundary manifest has an invalid dataset name or version");
    }
    if (ids.has(id)) throw new Error(`Boundary manifest has a duplicate dataset ID: ${id}`);
    ids.add(id);
    if (!matches(checksum, SHA256)) throw new Error(`Boundary manifest has an invalid SHA-256 for ${id} ${version}`);
    if (!Array.isArray(sources) || sources.length === 0) {
      throw new Error(`Boundary manifest must list at least one source for ${id} ${version}`);
    }
    return { id, version, sha256: checksum, sources: sources.map(parseSource) };
  });
  return { repository: manifest.repository, datasets };
}

async function readIfPresent(file: string): Promise<Uint8Array | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function writeAtomically(
  file: string,
  contents: string | Uint8Array,
  publish: typeof rename = rename,
): Promise<void> {
  const staging = await mkdtemp(path.join(path.dirname(file), `.${path.basename(file)}-`));
  try {
    const staged = path.join(staging, "file");
    await writeFile(staged, contents);
    await publish(staged, file);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function packAndPinBoundaryRelease(
  release: BoundaryReleaseInput,
  { manifestPath, cacheDir }: { manifestPath: string; cacheDir: string },
): Promise<void> {
  const { archive, pin } = createBoundaryRelease(release);
  const { id, version } = pin;
  readBoundaryArchive(archive, pin);

  const manifest = parseManifest(await readFile(manifestPath, "utf8"));
  const pinned = manifest.datasets.find((dataset) => dataset.id === id);
  if (
    pinned?.version === version &&
    (pinned.sha256 !== pin.sha256 || JSON.stringify(pinned.sources) !== JSON.stringify(pin.sources))
  ) {
    throw new Error(`${id} ${version} is already pinned with other contents. Use a new version`);
  }
  const datasets = pinned
    ? manifest.datasets.map((dataset) => (dataset.id === id ? pin : dataset))
    : [...manifest.datasets, pin];
  const updated = JSON.stringify({ ...manifest, datasets }, null, 2);
  parseManifest(updated);

  const archivePath = path.join(cacheDir, archiveName(pin));
  await mkdir(cacheDir, { recursive: true });
  try {
    await writeAtomically(archivePath, archive, link);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const cached = await readFile(archivePath);
    if (!cached.equals(archive)) {
      throw new Error(`${id} ${version} is already cached with other contents. Use a new version`);
    }
  }
  await writeAtomically(manifestPath, `${updated}\n`);

  const quotedArchivePath = "'" + archivePath.replaceAll("'", "'\\''") + "'";
  console.log(`${archivePath}
${archive.length} bytes, ${release.regions.length} regions, SHA-256 ${pin.sha256}

Before publishing, write release-notes.md with source credits, licence links,
applicable source disclaimers and the archive SHA-256 ${pin.sha256}.
After review, publish it before merging the pin:
gh release create ${releaseTag(pin)} ${quotedArchivePath} --repo ${manifest.repository} --latest=false --title "Boundaries: ${id} ${version}" --notes-file release-notes.md`);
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
  await writeAtomically(cachePath, archive);
  return archive;
}

async function holdsExactly(dir: string, files: ReadonlyMap<string, Uint8Array>): Promise<boolean> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
    throw error;
  });
  if (!entries || entries.filter((entry) => !entry.isDirectory()).length !== files.size) return false;
  if (entries.some((entry) => !entry.isDirectory() && !entry.isFile())) return false;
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
  outDir = path.resolve(outDir);
  const parent = path.dirname(outDir);
  if (!existsSync(parent)) throw new Error(`${parent} doesn't exist. Build the web app before packaging boundary files`);

  const files = new Map<string, Uint8Array>();
  for (const pin of manifest.datasets) {
    const archive = await verifiedArchive(pin, { manifest, cacheDir, fetch });
    for (const [name, bytes] of readBoundaryArchive(archive, pin)) files.set(name, bytes);
  }

  if (await holdsExactly(outDir, files)) return;
  const staging = await mkdtemp(path.join(parent, `.${path.basename(outDir)}-`));
  const next = path.join(staging, "next");
  const previous = path.join(staging, "previous");
  let keepBackup = false;
  try {
    await mkdir(next);
    for (const [name, bytes] of files) {
      const target = path.join(next, name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }

    let movedPrevious = false;
    try {
      await rename(outDir, previous);
      movedPrevious = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    try {
      await rename(next, outDir);
    } catch (error) {
      if (movedPrevious) {
        try {
          await rename(previous, outDir);
        } catch (restoreError) {
          keepBackup = true;
          throw new AggregateError([error, restoreError], `Could not restore boundary output. Backup is at ${previous}`);
        }
      }
      throw error;
    }
  } finally {
    if (keepBackup) await rm(next, { recursive: true, force: true });
    else await rm(staging, { recursive: true, force: true });
  }
}
