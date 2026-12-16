import { writeFile } from "node:fs/promises";
import { isSea } from "../src/meteoalarm/sea.ts";
import { encoded, simplify } from "./boundaries.ts";

const version = "2026_11_13";
const polygonOnly = new Set("GB UK LU CH LI SI LV UA AD IS IL EE".split(" "));

async function download(file: string) {
  const response = await fetch(`https://gitlab.com/api/v4/projects/72863924/repository/files/${file}/raw?ref=master`);
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return response.text();
}

type Point = [lon: number, lat: number];
interface Feature {
  properties: { country: string; code: string };
  geometry: { type: "Polygon"; coordinates: Point[][] } | { type: "MultiPolygon"; coordinates: Point[][][] };
}

const { features } = JSON.parse(await download(`MeteoAlarm_Geocodes_${version}.json`)) as { features: Feature[] };
const csv = await download(`MeteoAlarm_Geocodes-Aliases_${version}.csv`);
const regions = new Map<string, string>();
for (const { properties: { country, code }, geometry } of features) {
  if (polygonOnly.has(country) || isSea(code)) continue;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const rings = polygons.map(([ring]) => {
    const metresPerDegree = 111_320 * Math.cos(ring![0]![1] * Math.PI / 180);
    const flat = encoded(simplify(ring!, ([lon, lat]) => [lon * metresPerDegree, lat * 111_132]));
    return flat.length >= 6 ? flat : encoded(ring!);
  }).filter((ring) => ring.length >= 6);
  if (!rings.length || regions.has(code)) throw new Error(`Invalid or repeated region ${code}`);
  regions.set(code, JSON.stringify(rings));
}

const aliases = new Map<string, string>();
for (const row of csv.trim().split(/\r?\n/).slice(1)) {
  const [code, value, name] = row.split(",");
  if (!code || !value || !name) throw new Error(`Invalid alias ${row}`);
  if (regions.has(code) || isSea(code)) aliases.set(`${name}:${value}`, code);
}

function table(name: string, rows: Map<string, string>) {
  const lines = [...rows].map((row) => `  ${JSON.stringify(row)},`);
  return `export const ${name} = new Map<string, string>([\n${lines.join("\n")}\n]);\n`;
}

const source = `${table("ALIASES", aliases)}
${table("REGIONS", regions)}`;
await writeFile(new URL("../src/meteoalarm/regions.ts", import.meta.url), source);
console.log(`${regions.size} regions, ${aliases.size} aliases`);
