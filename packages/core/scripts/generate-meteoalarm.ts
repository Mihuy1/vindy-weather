import { writeFile } from "node:fs/promises";
import { METEOALARM_COUNTRIES } from "../src/meteoalarm/countries.ts";
import { isSea } from "../src/meteoalarm/sea.ts";
import { encoded, simplify } from "./boundaries.ts";

const version = "2026_11_13";
const polygonOnly = new Set("GB LU CH LI SI LV UA AD IS IL EE".split(" "));
const smallStates: Readonly<Record<string, { region: string; relation: number }>> = {
  MC: { region: "FR029", relation: 1124039 },
  SM: { region: "IT008", relation: 54624 },
  VA: { region: "IT012", relation: 36989 },
};
const regionCodeCountries = new Set(
  METEOALARM_COUNTRIES.map(({ country }) => country).filter((country) => !polygonOnly.has(country) && !smallStates[country]),
);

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

function ring(points: Point[]): number[] {
  const metresPerDegree = 111_320 * Math.cos(points[0]![1] * Math.PI / 180);
  const flat = encoded(simplify(points, ([lon, lat]) => [lon * metresPerDegree, lat * 111_132]));
  return flat.length >= 6 ? flat : encoded(points);
}

function polygons(geometry: Feature["geometry"]): number[][][] {
  const all = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return all.flatMap(([outer, ...holes]) => {
    const exterior = ring(outer!);
    if (exterior.length < 6) return [];
    return [[exterior, ...holes.map(ring).filter((hole) => hole.length >= 6)]];
  });
}

const regions = new Map<string, number[][][]>();
for (const { properties: { country, code }, geometry } of features) {
  if (!regionCodeCountries.has(country) || isSea(code)) continue;
  const shapes = polygons(geometry);
  if (!shapes.length || regions.has(code)) throw new Error(`Invalid or repeated region ${code}`);
  regions.set(code, shapes);
}
for (const country of regionCodeCountries) {
  if (![...regions.keys()].some((code) => code.startsWith(country))) {
    throw new Error(`No region shapes for ${country}`);
  }
}

for (const [country, { region: code, relation }] of Object.entries(smallStates)) {
  const response = await fetch(`https://polygons.openstreetmap.fr/get_geojson.py?id=${relation}&params=0`);
  if (!response.ok) throw new Error(`${country} outline: HTTP ${response.status}`);
  const region = regions.get(code);
  if (!region) throw new Error(`No region ${code} for ${country}`);
  region.push(...polygons((await response.json()) as Feature["geometry"]));
}

const aliases = new Map<string, string>();
for (const row of csv.trim().split(/\r?\n/).slice(1)) {
  const [code, value, name] = row.split(",");
  if (!code || !value || !name) throw new Error(`Invalid alias ${row}`);
  if (regions.has(code) || (isSea(code) && regionCodeCountries.has(code.slice(0, 2)))) aliases.set(`${name}:${value}`, code);
}

function table(name: string, rows: Map<string, string>) {
  const lines = [...rows].map((row) => `  ${JSON.stringify(row)},`);
  return `export const ${name} = new Map<string, string>([\n${lines.join("\n")}\n]);\n`;
}

const source = `${table("ALIASES", aliases)}
${table("REGIONS", new Map([...regions].map(([code, shapes]) => [code, JSON.stringify(shapes)])))}`;
await writeFile(new URL("../src/meteoalarm/regions.ts", import.meta.url), source);
const holes = [...regions.values()].flat().reduce((sum, rings) => sum + rings.length - 1, 0);
console.log(`${regions.size} regions, ${holes} holes, ${aliases.size} aliases`);
