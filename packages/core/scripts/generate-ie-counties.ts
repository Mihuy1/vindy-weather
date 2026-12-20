import { encoded, SCALE, simplify } from "./boundaries.ts";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const TAILTE_EIREANN_COUNTIES_URL =
  "https://services-eu1.arcgis.com/FH5XCsx8rYXqnjF5/arcgis/rest/services/Counties___OSi_National_Statutory_Boundaries___Generalised_20m/FeatureServer/0/query?where=1%3D1&outFields=ENGLISH&outSR=4326&geometryPrecision=6&f=geojson";

const MIN_ISLAND_KM2 = 0.1;

const FIPS: Readonly<Record<string, [code: string, name: string]>> = {
  CARLOW: ["EI01", "Carlow"],
  CAVAN: ["EI02", "Cavan"],
  CLARE: ["EI03", "Clare"],
  CORK: ["EI04", "Cork"],
  DONEGAL: ["EI06", "Donegal"],
  DUBLIN: ["EI07", "Dublin"],
  GALWAY: ["EI10", "Galway"],
  KERRY: ["EI11", "Kerry"],
  KILDARE: ["EI12", "Kildare"],
  KILKENNY: ["EI13", "Kilkenny"],
  LEITRIM: ["EI14", "Leitrim"],
  LAOIS: ["EI15", "Laois"],
  LIMERICK: ["EI16", "Limerick"],
  LONGFORD: ["EI18", "Longford"],
  LOUTH: ["EI19", "Louth"],
  MAYO: ["EI20", "Mayo"],
  MEATH: ["EI21", "Meath"],
  MONAGHAN: ["EI22", "Monaghan"],
  OFFALY: ["EI23", "Offaly"],
  ROSCOMMON: ["EI24", "Roscommon"],
  SLIGO: ["EI25", "Sligo"],
  TIPPERARY: ["EI26", "Tipperary"],
  WATERFORD: ["EI27", "Waterford"],
  WESTMEATH: ["EI29", "Westmeath"],
  WEXFORD: ["EI30", "Wexford"],
  WICKLOW: ["EI31", "Wicklow"],
};

type Position = [lon: number, lat: number];
interface Feature {
  properties: { ENGLISH: string };
  geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "MultiPolygon"; coordinates: Position[][][] };
}

const METRES_PER_DEGREE_LAT = 111_132;
const METRES_PER_DEGREE_LON = 111_320 * Math.cos((53.4 * Math.PI) / 180);

function toMetres([lon, lat]: Position): [number, number] {
  return [lon * METRES_PER_DEGREE_LON, lat * METRES_PER_DEGREE_LAT];
}

function areaKm2(ring: Position[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = toMetres(ring[i]!);
    const [xj, yj] = toMetres(ring[j]!);
    sum += xj * yi - xi * yj;
  }
  return Math.abs(sum) / 2 / 1e6;
}

const response = await fetch(TAILTE_EIREANN_COUNTIES_URL);
if (!response.ok) throw new Error(`Tailte Éireann answered with HTTP ${response.status}`);
const { features } = (await response.json()) as { features: Feature[] };
if (features.length !== 26) throw new Error(`Expected 26 counties, got ${features.length}`);

const counties = features
  .map(({ properties, geometry }) => {
    const entry = FIPS[properties.ENGLISH];
    if (!entry) throw new Error(`Unknown county ${properties.ENGLISH}`);
    const outerRings = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates).map(
      (rings) => rings[0]!,
    );
    const largest = Math.max(...outerRings.map(areaKm2));
    const polygons = outerRings
      .filter((ring) => {
        const area = areaKm2(ring);
        return area === largest || area >= MIN_ISLAND_KM2;
      })
      .map((ring) => encoded(simplify(ring, toMetres)))
      .filter((flat) => flat.length >= 6);
    return { code: entry[0], name: entry[1], polygons };
  })
  .sort((a, b) => a.code.localeCompare(b.code));

const lines = counties.map(
  ({ code, name, polygons }) => `  ["${code}", "${name}", [${polygons.map((flat) => `[${flat.join(",")}]`).join(",")}]],`,
);
const source = `import type { WarningPolygon, WarningRing } from "../types.ts";

export interface IrishCounty {
  code: string;
  name: string;
  polygons: WarningPolygon[];
}

const COUNTIES: readonly [code: string, name: string, polygons: number[][]][] = [
${lines.join("\n")}
];

let decoded: ReadonlyMap<string, IrishCounty> | undefined;

function polygon(deltas: number[]): WarningPolygon {
  const outer: WarningRing = [];
  let lat = 0;
  let lon = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    lat += deltas[i]!;
    lon += deltas[i + 1]!;
    outer.push([lat / ${SCALE}, lon / ${SCALE}]);
  }
  return { outer };
}

export function irishCounties(): ReadonlyMap<string, IrishCounty> {
  decoded ??= new Map(COUNTIES.map(([code, name, polygons]) => [code, { code, name, polygons: polygons.map(polygon) }]));
  return decoded;
}
`;

const target = fileURLToPath(new URL("../src/metie/counties.ts", import.meta.url));
await writeFile(target, source);
const points = counties.reduce((sum, county) => sum + county.polygons.reduce((n, flat) => n + flat.length / 2, 0), 0);
const polygonCount = counties.reduce((sum, county) => sum + county.polygons.length, 0);
console.log(`${counties.length} counties, ${polygonCount} polygons, ${points} points, ${source.length} bytes`);
