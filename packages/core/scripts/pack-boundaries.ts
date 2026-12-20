import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Position, RegionBoundary } from "./boundary-files.ts";
import { packAndPinBoundaryRelease, sha256 } from "./boundary-releases.ts";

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

await packAndPinBoundaryRelease({
  dataset: { id, version },
  regions,
  sources: [{ url, retrieved, sha256: sha256(sourceBytes) }],
  tilesPerDegree: Number(values["tiles-per-degree"]),
}, { manifestPath: values.manifest, cacheDir: values.cache });
