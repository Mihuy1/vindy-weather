import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { irishCounties } from "../src/metie/counties.ts";
import type { Position, RegionBoundary } from "./boundary-files.ts";
import { packAndPinBoundaryRelease, sha256 } from "./boundary-releases.ts";

const TAILTE_EIREANN_COUNTIES_URL =
  "https://services-eu1.arcgis.com/FH5XCsx8rYXqnjF5/arcgis/rest/services/Counties___OSi_National_Statutory_Boundaries___Generalised_20m/FeatureServer/0/query?where=1%3D1&outFields=ENGLISH&outSR=4326&geometryPrecision=6&f=geojson";

interface Feature {
  properties: { ENGLISH: string };
  geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "MultiPolygon"; coordinates: Position[][][] };
}

const [source, retrieved, version] = process.argv.slice(2);
if (!source || !retrieved || !version) {
  throw new Error("Usage: generate-ie-counties.ts <counties.geojson> <YYYY-MM-DD> <version>");
}
const bytes = await readFile(source);
const { features } = JSON.parse(bytes.toString()) as { features: Feature[] };
if (features.length !== irishCounties.size) throw new Error(`Expected 26 counties, got ${features.length}`);
const codes = new Map([...irishCounties.values()].map(({ code, name }) => [name.toUpperCase(), code]));
const regions = features.map(({ properties, geometry }): RegionBoundary => {
  const code = codes.get(properties.ENGLISH);
  if (!code) throw new Error(`Unknown county ${properties.ENGLISH}`);
  if (geometry.type === "Polygon") return { code, components: [geometry.coordinates] };
  if (geometry.type === "MultiPolygon") return { code, components: geometry.coordinates };
  throw new Error(`${code} isn't a polygon`);
});
await packAndPinBoundaryRelease({
  dataset: { id: "ie-counties", version },
  regions: regions.sort((a, b) => a.code.localeCompare(b.code)),
  sources: [{ url: TAILTE_EIREANN_COUNTIES_URL, retrieved, sha256: sha256(bytes) }],
}, {
  manifestPath: fileURLToPath(new URL("../src/boundaries/manifest.json", import.meta.url)),
  cacheDir: fileURLToPath(new URL("../boundary-cache", import.meta.url)),
});
