type Position = [lon: number, lat: number];
const TOLERANCE_METRES = 100;
export const SCALE = 10_000;

export function simplify(ring: Position[], toMetres: (point: Position) => Position): Position[] {
  const points = ring.map(toMetres);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    const [ax, ay] = points[first]!;
    const [bx, by] = points[last]!;
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    let farthest = -1;
    let farthestDistance = TOLERANCE_METRES;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = points[i]!;
      const distance =
        length === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / length;
      if (distance > farthestDistance) {
        farthest = i;
        farthestDistance = distance;
      }
    }
    if (farthest !== -1) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return ring.filter((_, i) => keep[i] === 1);
}

export function encoded(ring: Position[]): number[] {
  const flat: number[] = [];
  let lastLat = 0;
  let lastLon = 0;
  for (const [lon, lat] of ring) {
    const intLat = Math.round(lat * SCALE);
    const intLon = Math.round(lon * SCALE);
    if (flat.length > 0 && intLat === lastLat && intLon === lastLon) continue;
    flat.push(intLat - lastLat, intLon - lastLon);
    lastLat = intLat;
    lastLon = intLon;
  }
  const [firstLat, firstLon] = flat;
  if (flat.length > 2 && lastLat === firstLat && lastLon === firstLon) flat.splice(-2, 2);
  return flat;
}
