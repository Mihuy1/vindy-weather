import type { WarningPolygon } from "../types.ts";
import { ALIASES, REGIONS } from "./regions.ts";
import { isSea } from "./sea.ts";
import type { MeteoalarmGeocode } from "./warnings-parse.ts";

declare const console: { warn(message: string, detail: unknown): void };

const decoded = new Map<string, WarningPolygon[]>();

function points(deltas: number[]): WarningPolygon {
  const ring: WarningPolygon = [];
  let lat = 0;
  let lon = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    lat += deltas[i]!;
    lon += deltas[i + 1]!;
    ring.push([lat / 10_000, lon / 10_000]);
  }
  return ring;
}

function outlineBridgedToHoles([exterior, ...holes]: number[][]): WarningPolygon {
  const outline = points(exterior!);
  const start = outline[0]!;
  for (const hole of holes) {
    const inner = points(hole);
    outline.push(start, ...inner, inner[0]!);
  }
  return outline;
}

export function regionPolygons(geocodes: readonly MeteoalarmGeocode[]): WarningPolygon[] | "sea" | undefined {
  for (const { name, value } of geocodes) {
    const code = name === "EMMA_ID" ? value : ALIASES.get(`${name}:${value}`);
    if (!code) continue;
    if (isSea(code)) return "sea";
    const encoded = REGIONS.get(code);
    if (!encoded) continue;
    let polygons = decoded.get(code);
    if (!polygons) {
      polygons = (JSON.parse(encoded) as number[][][]).map(outlineBridgedToHoles);
      decoded.set(code, polygons);
    }
    return [...polygons];
  }
  console.warn("Unknown MeteoAlarm region", geocodes);
  return undefined;
}
