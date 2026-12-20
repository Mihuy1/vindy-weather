import type { Coordinates, WarningPolygon, WarningRing } from "../types.ts";

function decimalOffsets(from: number, to: number, point: number): [bigint, bigint] {
  const decimals = [from, to, point].map((coordinate) => {
    const [significand, exponent = "0"] = String(coordinate).split("e");
    const [integer, fraction = ""] = significand!.split(".");
    return { coefficient: BigInt(integer + fraction), exponent: Number(exponent) - fraction.length };
  });
  const scale = Math.min(...decimals.map(({ exponent }) => exponent));
  const [start, end, position] = decimals.map(({ coefficient, exponent }) => coefficient * 10n ** BigInt(exponent - scale));
  return [end! - start!, position! - start!];
}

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
  if (fromLat === toLat) return lon >= fromLon && lon <= toLon ? "on" : "elsewhere";
  if (lat === toLat) return lon === toLon ? "on" : "elsewhere";
  if (lat === fromLat || fromLon === toLon) {
    if (lon === fromLon) return "on";
    return lon < fromLon ? "west" : "elsewhere";
  }
  if (lon <= Math.min(fromLon, toLon)) return "west";
  if (lon >= Math.max(fromLon, toLon)) return "elsewhere";

  const edgeLat = toLat - fromLat;
  const edgeLon = toLon - fromLon;
  const pointLat = lat - fromLat;
  const pointLon = lon - fromLon;
  const left = edgeLon * pointLat;
  const right = edgeLat * pointLon;
  const side = left - right;
  const coordinateScale = Math.max(
    Math.abs(fromLat), Math.abs(toLat), Math.abs(lat),
    Math.abs(fromLon), Math.abs(toLon), Math.abs(lon),
  );
  const differenceError = 4 * (Number.EPSILON * coordinateScale + Number.MIN_VALUE);
  const productError = differenceError * (edgeLat + pointLat + Math.abs(edgeLon) + Math.abs(pointLon) + 2 * differenceError);
  const arithmeticError = Number.EPSILON * (Math.abs(left) + Math.abs(right));
  const uncertainty = 2 * (productError + arithmeticError) + 4 * Number.MIN_VALUE;
  if (Math.abs(side) > uncertainty) return side > 0 ? "west" : "elsewhere";

  const [exactEdgeLat, exactPointLat] = decimalOffsets(fromLat, toLat, lat);
  const [exactEdgeLon, exactPointLon] = decimalOffsets(fromLon, toLon, lon);
  const exactSide = exactEdgeLon * exactPointLat - exactEdgeLat * exactPointLon;
  if (exactSide === 0n) return "on";
  return exactSide > 0n ? "west" : "elsewhere";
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
