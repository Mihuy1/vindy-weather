import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import manifest from "../src/boundaries/manifest.json" with { type: "json" };
import { createRegionLookup } from "../src/boundaries/lookup.ts";
import { readBoundaryArchive } from "./boundary-archive.ts";
import { archiveName, sha256 } from "./boundary-releases.ts";
import type { Position } from "./boundary-files.ts";
import { parseCompareArgs, startCompare } from "./compare-options.ts";

const pin = manifest.datasets.find(({ id }) => id === "ie-counties")!;
const scale = 2_000_000;
const fips = "– CARLOW CAVAN CLARE CORK – DONEGAL DUBLIN – – GALWAY KERRY KILDARE KILKENNY LEITRIM LAOIS LIMERICK – LONGFORD LOUTH MAYO MEATH MONAGHAN OFFALY ROSCOMMON SLIGO TIPPERARY WATERFORD – WESTMEATH WEXFORD WICKLOW".split(" ");

type Feature = {
  properties: { ENGLISH: string };
  geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "MultiPolygon"; coordinates: Position[][][] };
};

function sourceComponents(feature: Feature) {
  const index = fips.indexOf(feature.properties.ENGLISH);
  if (index < 1) throw new Error(feature.properties.ENGLISH);
  const code = "EI" + String(index).padStart(2, "0");
  const { geometry } = feature;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => {
    const rings = polygon.map((ring) => ring.map(([x, y]): Position => {
      const point: Position = [Math.round(x * scale), Math.round(y * scale)];
      if (point[0] / scale !== x || point[1] / scale !== y) throw new Error("Unexpected source precision");
      return point;
    }));
    const xs = rings[0]!.map(([x]) => x);
    const ys = rings[0]!.map(([, y]) => y);
    return { code, rings, left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
  });
}

function covers(rings: Position[][], x: number, y: number) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = ring[i - 1]!;
      const [c, d] = ring[i]!;
      if (x < Math.min(a, c) || x > Math.max(a, c)) continue;
      const cross = (c - a) * (y - b) - (d - b) * (x - a);
      if (cross === 0 && y >= Math.min(b, d) && y <= Math.max(b, d)) return true;
      if ((a > x) !== (c > x) && (cross > 0) === (c > a)) inside = !inside;
    }
  }
  return inside;
}

async function compare(sourcePath: string, shard: number, workers: number) {
  const source = readFileSync(sourcePath);
  const archive = readFileSync(new URL("../boundary-cache/" + archiveName(pin), import.meta.url));
  if (sha256(source) !== pin.sources[0]!.sha256 || sha256(archive) !== pin.sha256) throw new Error("Pin mismatch");
  const files = readBoundaryArchive(archive, pin);
  const lookup = createRegionLookup(async (path) => files.get(path)!);
  const components = (JSON.parse(source.toString()).features as Feature[]).flatMap(sourceComponents);
  const counts = { grid: 0, vertices: 0, midpoints: 0, offsets: 0, misses: 0, extras: 0 };
  async function check(x: number, y: number, kind: "grid" | "vertices" | "midpoints" | "offsets") {
    counts[kind]++;
    const point = { lon: x / scale, lat: y / scale };
    const actual = await lookup(pin, point);
    const expected = new Set<string>();
    for (const part of components) {
      if (x >= part.left && x <= part.right && y >= part.bottom && y <= part.top && covers(part.rings, x, y)) {
        expected.add(part.code);
      }
    }
    const before = counts.misses + counts.extras;
    for (const code of expected) if (!actual.has(code)) counts.misses++;
    for (const code of actual) if (!expected.has(code)) counts.extras++;
    if (before < 5 && before !== counts.misses + counts.extras) console.error(kind, point, expected, actual);
  }
  let n = 0;
  for (let x = -1100; x <= -500; x += 2) {
    for (let y = 5100; y <= 5600; y += 2) {
      if (n++ % workers === shard) await check(x * 20000, y * 20000, "grid");
    }
  }
  for (const { rings } of components) {
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        if (n++ % workers !== shard) continue;
        const [a, b] = ring[i - 1]!;
        const [c, d] = ring[i]!;
        const x = (a + c) / 2;
        const y = (b + d) / 2;
        await check(a, b, "vertices");
        await check(x, y, "midpoints");
        const east = 111320 * Math.cos(y / scale * Math.PI / 180);
        const north = 111132;
        const dx = (c - a) * east;
        const dy = (d - b) * north;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        for (const m of [1, 10, 25, 50, 100]) {
          const u = Math.round(m * scale * dy / length / east);
          const v = Math.round(m * scale * dx / length / north);
          await check(x + u, y - v, "offsets");
          await check(x - u, y + v, "offsets");
        }
      }
    }
  }
  return counts;
}

if (isMainThread) {
  const options = parseCompareArgs(process.argv.slice(2));
  if (options.positionals.length !== 1) throw new Error("Usage: compare-ie-counties.ts [--fast] <counties.geojson>");
  const sourcePath = options.positionals[0]!;
  startCompare(options);
  const totals: Record<string, number> = {};
  await Promise.all(Array.from({ length: options.workers }, (_, shard) => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { sourcePath, shard, workers: options.workers } });
    worker.on("message", (counts: Record<string, number>) => {
      for (const [key, count] of Object.entries(counts)) totals[key] = (totals[key] ?? 0) + count;
    });
    worker.on("error", reject);
    worker.on("exit", (code) => code ? reject(new Error(`Worker exited ${code}`)) : resolve());
  })));
  console.log(totals);
  if (totals.misses || totals.extras) process.exitCode = 1;
} else {
  const { sourcePath, shard, workers } = workerData as { sourcePath: string; shard: number; workers: number };
  parentPort!.postMessage(await compare(sourcePath, shard, workers));
}
