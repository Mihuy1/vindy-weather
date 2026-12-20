import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readBoundaryArchive } from "./boundary-archive.ts";
import type { Position, RegionBoundary } from "./boundary-files.ts";
import { archiveName, createBoundaryRelease, parseManifest, releaseTag, sha256 } from "./boundary-releases.ts";

interface Feature {
  properties: Record<string, unknown>;
  geometry:
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] };
}

const { values } = parseArgs({
  options: {
    id: { type: "string" },
    version: { type: "string" },
    source: { type: "string" },
    "source-url": { type: "string" },
    retrieved: { type: "string" },
    "code-property": { type: "string", default: "code" },
    "tiles-per-degree": { type: "string", default: "2" },
    manifest: { type: "string", default: fileURLToPath(new URL("../src/boundaries/manifest.json", import.meta.url)) },
    cache: { type: "string", default: fileURLToPath(new URL("../boundary-cache", import.meta.url)) },
  },
});
const { id, version, source, "source-url": url, retrieved } = values;
if (!id || !version || !source || !url || !retrieved) {
  throw new Error("--id, --version, --source, --source-url and --retrieved are required");
}

const sourceBytes = await readFile(source);
const { features } = JSON.parse(sourceBytes.toString("utf8")) as { features: Feature[] };
const regions = features.map(({ properties, geometry }): RegionBoundary => {
  const code = properties[values["code-property"]];
  if (typeof code !== "string") throw new Error(`A feature has no ${values["code-property"]} property`);
  if (geometry.type === "Polygon") return { code, components: [geometry.coordinates] };
  if (geometry.type === "MultiPolygon") return { code, components: geometry.coordinates };
  throw new Error(`${code} isn't a polygon`);
});

const { archive, pin } = createBoundaryRelease({
  dataset: { id, version },
  regions,
  sources: [{ url, retrieved, sha256: sha256(sourceBytes) }],
  tilesPerDegree: Number(values["tiles-per-degree"]),
});
readBoundaryArchive(archive, pin);

const manifest = parseManifest(await readFile(values.manifest, "utf8"));
const pinned = manifest.datasets.find((dataset) => dataset.id === id);
if (pinned?.version === version && pinned.sha256 !== pin.sha256) {
  throw new Error(`${id} ${version} is already pinned with other contents. Use a new version`);
}
const updated = JSON.stringify(
  { ...manifest, datasets: [...manifest.datasets.filter((dataset) => dataset.id !== id), pin] },
  null,
  2,
);
parseManifest(updated);

const archivePath = path.join(values.cache, archiveName(pin));
await mkdir(values.cache, { recursive: true });
await writeFile(archivePath, archive);
await writeFile(values.manifest, `${updated}\n`);
console.log(`${archivePath}
${archive.length} bytes, ${regions.length} regions, SHA-256 ${pin.sha256}

After review, publish it before merging the pin:
gh release create ${releaseTag(pin)} "${archivePath}" --repo ${manifest.repository} --latest=false --title "Boundaries: ${id} ${version}" --notes "SHA-256 ${pin.sha256}"`);
