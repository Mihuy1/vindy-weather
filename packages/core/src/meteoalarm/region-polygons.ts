import type { WarningPolygon, WarningRing } from "../types.ts";
import { ALIASES, REGIONS } from "./regions.ts";
import { isSea } from "./sea.ts";
import type { MeteoalarmGeocode } from "./warnings-parse.ts";

const decoded = new Map<string, WarningPolygon[]>();

function points(deltas: number[]): WarningRing {
  const ring: WarningRing = [];
  let lat = 0;
  let lon = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    lat += deltas[i]!;
    lon += deltas[i + 1]!;
    ring.push([lat / 10_000, lon / 10_000]);
  }
  return ring;
}

function polygon([exterior, ...holes]: number[][]): WarningPolygon {
  const outer = points(exterior!);
  return holes.length > 0 ? { outer, holes: holes.map(points) } : { outer };
}

function regionCode({ name, value }: MeteoalarmGeocode): string | undefined {
  return name === "EMMA_ID" ? value : ALIASES.get(`${name}:${value}`);
}

export function hasSeaGeocode(geocodes: readonly MeteoalarmGeocode[]): boolean {
  return geocodes.some((geocode) => {
    const code = regionCode(geocode);
    return code !== undefined && isSea(code);
  });
}

export function regionPolygons(geocodes: readonly MeteoalarmGeocode[]): WarningPolygon[] | undefined {
  const explicit = geocodes.filter(({ name }) => name === "EMMA_ID");
  const aliases = geocodes.filter(({ name }) => name !== "EMMA_ID");
  for (const geocode of [...explicit, ...aliases]) {
    const code = regionCode(geocode);
    if (!code) continue;
    const encoded = REGIONS.get(code);
    if (!encoded) continue;
    let polygons = decoded.get(code);
    if (!polygons) {
      polygons = (JSON.parse(encoded) as number[][][]).map(polygon);
      decoded.set(code, polygons);
    }
    return [...polygons];
  }
  return undefined;
}
