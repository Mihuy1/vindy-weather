import type { Coordinates, WarningPolygon, WarningRing } from "../types.ts";

export function relativeToEdge(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
  lat: number,
  lon: number,
): "on" | "west" | "elsewhere" {
  if (fromLat > toLat || (fromLat === toLat && fromLon > toLon)) {
    return relativeToEdge(toLat, toLon, fromLat, fromLon, lat, lon);
  }
  if (lat < fromLat || lat > toLat) return "elsewhere";
  const side = (toLon - fromLon) * (lat - fromLat) - (toLat - fromLat) * (lon - fromLon);
  if (side === 0 && lon >= Math.min(fromLon, toLon) && lon <= Math.max(fromLon, toLon)) return "on";
  return lat < toLat && side > 0 ? "west" : "elsewhere";
}

function ringContainment(ring: WarningRing, lat: number, lon: number): "on" | "inside" | "outside" {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [fromLat, fromLon] = ring[j]!;
    const [toLat, toLon] = ring[i]!;
    const position = relativeToEdge(fromLat, fromLon, toLat, toLon, lat, lon);
    if (position === "on") return "on";
    if (position === "west") inside = !inside;
  }
  return inside ? "inside" : "outside";
}

export function polygonContains({ outer, holes }: WarningPolygon, { lat, lon }: Coordinates): boolean {
  let inside = false;
  const outerState = ringContainment(outer, lat, lon);
  if (outerState === "on") return true;
  if (outerState === "inside") inside = !inside;
  if (holes) {
    for (const hole of holes) {
      const holeState = ringContainment(hole, lat, lon);
      if (holeState === "on") return true;
      if (holeState === "inside") inside = !inside;
    }
  }
  return inside;
}
