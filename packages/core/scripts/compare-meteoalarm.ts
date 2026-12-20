import { readFileSync } from "node:fs";
import path from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createRegionLookup } from "../src/boundaries/lookup.ts";
import manifest from "../src/boundaries/manifest.json" with { type: "json" };
import { METEOALARM_COUNTRIES } from "../src/meteoalarm/countries.ts";
import { METEOALARM_ALIASES, METEOALARM_REGION_CODES } from "../src/meteoalarm/region-codes.ts";
import { isSea } from "../src/meteoalarm/sea.ts";
import { readBoundaryArchive } from "./boundary-archive.ts";
import type { Position } from "./boundary-files.ts";
import { archiveName, sha256 } from "./boundary-releases.ts";
import { parseCompareArgs, startCompare } from "./compare-options.ts";
import { REVIEWED_SELF_INTERSECTIONS } from "./generate-meteoalarm.ts";

const pin = manifest.datasets.find(({ id }) => id === "meteoalarm-regions")!;

const SMALL_STATES = [
  { country: "MC", region: "FR029", file: "osm-1124039.geojson", sourceIndex: 2 },
  { country: "SM", region: "IT008", file: "osm-54624.geojson", sourceIndex: 3 },
  { country: "VA", region: "IT012", file: "osm-36989.geojson", sourceIndex: 4 },
] as const;

const SMALL_STATE_COUNTRIES = new Set<string>(SMALL_STATES.map(({ country }) => country));
const REGION_CODE_COUNTRIES = new Set(
  METEOALARM_COUNTRIES
    .filter(({ country, polygonOnly }) => !polygonOnly && !SMALL_STATE_COUNTRIES.has(country))
    .map(({ country }) => country),
);

interface Feature {
  properties: { country: string; code: string };
  geometry:
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] };
}

interface SourceComponent {
  code: string;
  componentIndex: number;
  rings: Position[][];
  west: number;
  east: number;
  south: number;
  north: number;
}

type SampleKind =
  | "grid"
  | "seams"
  | "vertices"
  | "midpoints"
  | "offsets"
  | "holes"
  | "smallComponents"
  | "selfIntersections";

interface Totals {
  grid: number;
  seams: number;
  vertices: number;
  midpoints: number;
  offsets: number;
  holes: number;
  smallComponents: number;
  selfIntersections: number;
  strictQueries: number;
  strictMisses: number;
  strictExtras: number;
  edgeQueries: number;
  edgeMisses: number;
  edgeExtras: number;
  zeroLengthEdges: number;
}

function emptyTotals(): Totals {
  return {
    grid: 0,
    seams: 0,
    vertices: 0,
    midpoints: 0,
    offsets: 0,
    holes: 0,
    smallComponents: 0,
    selfIntersections: 0,
    strictQueries: 0,
    strictMisses: 0,
    strictExtras: 0,
    edgeQueries: 0,
    edgeMisses: 0,
    edgeExtras: 0,
    zeroLengthEdges: 0,
  };
}

function toDecimal(value: number): { c: bigint; e: number } {
  const [sig, exp = "0"] = String(value).split("e");
  const [int, frac = ""] = sig!.split(".");
  return { c: BigInt(int + frac), e: Number(exp) - frac.length };
}

function exactCrossSign(ax: number, ay: number, bx: number, by: number, px: number, py: number): -1 | 0 | 1 {
  const dx = bx - ax;
  const dy = by - ay;
  const qx = px - ax;
  const qy = py - ay;
  const left = dx * qy;
  const right = dy * qx;
  const cross = left - right;
  const scale = Math.max(Math.abs(ax), Math.abs(bx), Math.abs(px), Math.abs(ay), Math.abs(by), Math.abs(py));
  const diffErr = 4 * (Number.EPSILON * scale + Number.MIN_VALUE);
  const prodErr = diffErr * (Math.abs(dx) + Math.abs(dy) + Math.abs(qx) + Math.abs(qy) + 2 * diffErr);
  const arithErr = Number.EPSILON * (Math.abs(left) + Math.abs(right));
  const bound = 2 * (prodErr + arithErr) + 4 * Number.MIN_VALUE;
  if (Math.abs(cross) > bound) return cross > 0 ? 1 : -1;

  const xs = [ax, bx, px].map(toDecimal);
  const ys = [ay, by, py].map(toDecimal);
  const ex = Math.min(...xs.map(({ e }) => e));
  const ey = Math.min(...ys.map(({ e }) => e));
  const [aX, bX, pX] = xs.map(({ c, e }) => c * 10n ** BigInt(e - ex));
  const [aY, bY, pY] = ys.map(({ c, e }) => c * 10n ** BigInt(e - ey));
  const exact = (bX! - aX!) * (pY! - aY!) - (bY! - aY!) * (pX! - aX!);
  return exact > 0n ? 1 : exact < 0n ? -1 : 0;
}

function verticalRayComponent(rings: Position[][], lon: number, lat: number): "on" | "inside" | "outside" {
  let inside = false;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i += 1) {
      let [ax, ay] = ring[i - 1]!;
      let [bx, by] = ring[i]!;
      if (ax > bx || (ax === bx && ay > by)) {
        [ax, ay, bx, by] = [bx, by, ax, ay];
      }
      if (lon < ax || lon > bx) continue;
      if (ax === bx) {
        if (lat >= ay && lat <= by) return "on";
        continue;
      }
      if (lon === bx) {
        if (lat === by) return "on";
        continue;
      }
      if (lon === ax) {
        if (lat === ay) return "on";
        if (lat < ay) inside = !inside;
        continue;
      }
      const sign = exactCrossSign(ax, ay, bx, by, lon, lat);
      if (sign === 0) return "on";
      if (sign < 0) inside = !inside;
    }
  }
  return inside ? "inside" : "outside";
}

function geometryComponents(geometry: Feature["geometry"]): Position[][][] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

function loadSources(sourceDir: string): { components: SourceComponent[]; aliasCount: number } {
  const geocodesBytes = readFileSync(path.join(sourceDir, "geocodes.json"));
  const aliasesBytes = readFileSync(path.join(sourceDir, "aliases.csv"));
  if (sha256(geocodesBytes) !== pin.sources[0]!.sha256) throw new Error("geocodes.json SHA-256 mismatch");
  if (sha256(aliasesBytes) !== pin.sources[1]!.sha256) throw new Error("aliases.csv SHA-256 mismatch");

  const { features } = JSON.parse(geocodesBytes.toString("utf8")) as { features: Feature[] };
  const byCode = new Map<string, Position[][][]>();
  for (const { properties: { country, code }, geometry } of features) {
    if (!REGION_CODE_COUNTRIES.has(country) || isSea(code)) continue;
    byCode.set(code, geometryComponents(geometry));
  }
  for (const state of SMALL_STATES) {
    const bytes = readFileSync(path.join(sourceDir, state.file));
    if (sha256(bytes) !== pin.sources[state.sourceIndex]!.sha256) {
      throw new Error(`${state.file} SHA-256 mismatch`);
    }
    const geometry = JSON.parse(bytes.toString("utf8")) as Feature["geometry"];
    byCode.get(state.region)!.push(...geometryComponents(geometry));
  }

  const expectedCodes = new Set(byCode.keys());
  if (expectedCodes.size !== METEOALARM_REGION_CODES.size) {
    throw new Error(`Region code count mismatch: ${expectedCodes.size} vs ${METEOALARM_REGION_CODES.size}`);
  }
  for (const code of expectedCodes) {
    if (!METEOALARM_REGION_CODES.has(code)) throw new Error(`Missing code ${code} in METEOALARM_REGION_CODES`);
  }

  const expectedAliases = new Map<string, string>();
  for (const row of aliasesBytes.toString("utf8").trim().split(/\r?\n/).slice(1)) {
    const [code, value, name] = row.split(",");
    if (code && value && name && (byCode.has(code) || (isSea(code) && REGION_CODE_COUNTRIES.has(code.slice(0, 2))))) {
      expectedAliases.set(`${name}:${value}`, code);
    }
  }
  if (expectedAliases.size !== METEOALARM_ALIASES.size) {
    throw new Error(`Alias count mismatch: ${expectedAliases.size} vs ${METEOALARM_ALIASES.size}`);
  }
  for (const [key, code] of expectedAliases) {
    if (METEOALARM_ALIASES.get(key) !== code) throw new Error(`Alias mismatch for ${key}`);
  }

  const components: SourceComponent[] = [];
  for (const [code, polygons] of byCode) {
    for (let componentIndex = 0; componentIndex < polygons.length; componentIndex += 1) {
      const rings = polygons[componentIndex]!;
      let west = Infinity;
      let east = -Infinity;
      let south = Infinity;
      let north = -Infinity;
      for (const ring of rings) {
        for (const [lon, lat] of ring) {
          if (lon < west) west = lon;
          if (lon > east) east = lon;
          if (lat < south) south = lat;
          if (lat > north) north = lat;
        }
      }
      components.push({ code, componentIndex, rings, west, east, south, north });
    }
  }
  return { components, aliasCount: expectedAliases.size };
}

function ringInteriorPoint(ring: Position[]): Position | undefined {
  let south = Infinity;
  let north = -Infinity;
  for (const [, lat] of ring) {
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  for (const fraction of [0.5, 0.37, 0.63, 0.25, 0.75]) {
    const y = south + (north - south) * fraction;
    const xs: number[] = [];
    for (let i = 1; i < ring.length; i += 1) {
      const [ax, ay] = ring[i - 1]!;
      const [bx, by] = ring[i]!;
      if ((ay > y) !== (by > y)) {
        xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const midX = (xs[i]! + xs[i + 1]!) / 2;
      if (verticalRayComponent([ring], midX, y) === "inside") return [midX, y];
    }
  }
  return undefined;
}

function buildSpatialIndex(components: readonly SourceComponent[]) {
  const cells = new Map<string, SourceComponent[]>();
  const populatedCells: [number, number][] = [];
  for (const component of components) {
    for (let cy = Math.floor(component.south); cy <= Math.floor(component.north); cy += 1) {
      for (let cx = Math.floor(component.west); cx <= Math.floor(component.east); cx += 1) {
        const key = `${cy}_${cx}`;
        const list = cells.get(key);
        if (list) list.push(component);
        else {
          cells.set(key, [component]);
          populatedCells.push([cy, cx]);
        }
      }
    }
  }
  populatedCells.sort(([ay, ax], [by, bx]) => ay - by || ax - bx);
  return { cells, populatedCells };
}

async function compareShard(sourceDir: string, shard: number, workers: number): Promise<Totals> {
  const archive = readFileSync(new URL("../boundary-cache/" + archiveName(pin), import.meta.url));
  if (sha256(archive) !== pin.sha256) throw new Error("Archive SHA-256 mismatch");
  const files = readBoundaryArchive(archive, pin);
  const lookup = createRegionLookup(async (filePath) => files.get(filePath)!);
  const { components } = loadSources(sourceDir);
  const { cells, populatedCells } = buildSpatialIndex(components);
  const totals = emptyTotals();
  let mismatchLogs = 0;

  async function check(lon: number, lat: number, kind: SampleKind): Promise<void> {
    totals[kind] += 1;
    const actual = await lookup(pin, { lat, lon });
    const candidates = cells.get(`${Math.floor(lat)}_${Math.floor(lon)}`) ?? [];
    const expected = new Set<string>();
    let onAnyEdge = false;
    for (const part of candidates) {
      if (lon < part.west || lon > part.east || lat < part.south || lat > part.north) continue;
      const state = verticalRayComponent(part.rings, lon, lat);
      if (state === "on") {
        onAnyEdge = true;
        expected.add(part.code);
      } else if (state === "inside") {
        expected.add(part.code);
      }
    }

    let misses = 0;
    let extras = 0;
    for (const code of expected) if (!actual.has(code)) misses += 1;
    for (const code of actual) if (!expected.has(code)) extras += 1;

    if (onAnyEdge) {
      totals.edgeQueries += 1;
      totals.edgeMisses += misses;
      totals.edgeExtras += extras;
    } else {
      totals.strictQueries += 1;
      totals.strictMisses += misses;
      totals.strictExtras += extras;
    }

    if ((misses > 0 || extras > 0) && mismatchLogs < 10) {
      mismatchLogs += 1;
      console.error("MISMATCH", kind, { lat, lon, onAnyEdge, expected: [...expected], actual: [...actual] });
    }
  }

  let seq = 0;
  for (const [cy, cx] of populatedCells) {
    if (seq++ % workers !== shard) continue;
    for (let dy = 0; dy < 20; dy += 1) {
      const lat = cy + dy * 0.05;
      for (let dx = 0; dx < 20; dx += 1) {
        const lon = cx + dx * 0.05;
        await check(lon, lat, "grid");
      }
    }
  }

  for (let idx = 0; idx < components.length; idx += 1) {
    if (idx % workers !== shard) continue;
    const part = components[idx]!;
    const interior = ringInteriorPoint(part.rings[0]!);
    if (interior) await check(interior[0], interior[1], "smallComponents");

    for (let r = 1; r < part.rings.length; r += 1) {
      const holePoint = ringInteriorPoint(part.rings[r]!);
      if (holePoint) await check(holePoint[0], holePoint[1], "holes");
    }

    const firstLatSeam = Math.ceil(part.south * 2) / 2;
    for (let lat = firstLatSeam; lat <= part.north; lat += 0.5) {
      const lon = (part.west + part.east) / 2;
      await check(lon, lat, "seams");
      await check(lon, lat - 1e-6, "seams");
      await check(lon, lat + 1e-6, "seams");
    }
    const firstLonSeam = Math.ceil(part.west * 2) / 2;
    for (let lon = firstLonSeam; lon <= part.east; lon += 0.5) {
      const lat = (part.south + part.north) / 2;
      await check(lon, lat, "seams");
      await check(lon - 1e-6, lat, "seams");
      await check(lon + 1e-6, lat, "seams");
    }
  }

  const reviewedKeys = new Set(REVIEWED_SELF_INTERSECTIONS.map(({ code, componentIndex }) => `${code}#${componentIndex}`));
  for (const part of components) {
    const isSelfIntersecting = reviewedKeys.has(`${part.code}#${part.componentIndex}`);
    for (const ring of part.rings) {
      for (let i = 1; i < ring.length; i += 1) {
        if (seq++ % workers !== shard) continue;
        const [ax, ay] = ring[i - 1]!;
        const [bx, by] = ring[i]!;
        await check(ax, ay, "vertices");
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        const east = 111_320 * Math.cos((my * Math.PI) / 180);
        const north = 111_132;
        const dx = (bx - ax) * east;
        const dy = (by - ay) * north;
        const length = Math.hypot(dx, dy);
        if (length === 0) {
          totals.zeroLengthEdges += 1;
          continue;
        }
        await check(mx, my, "midpoints");
        const distances = isSelfIntersecting ? [0.1, 1, 10, 25, 100] : [1, 25];
        for (const metres of distances) {
          const ux = (metres * dy) / length / east;
          const uy = (metres * dx) / length / north;
          await check(mx + ux, my - uy, isSelfIntersecting ? "selfIntersections" : "offsets");
          await check(mx - ux, my + uy, isSelfIntersecting ? "selfIntersections" : "offsets");
        }
      }
    }
  }

  return totals;
}

if (isMainThread) {
  const options = parseCompareArgs(process.argv.slice(2));
  if (options.positionals.length !== 1) throw new Error("Usage: compare-meteoalarm.ts [--fast] <source-dir>");
  const sourceDir = options.positionals[0]!;
  startCompare(options);
  const start = Date.now();
  const totals = emptyTotals();
  await Promise.all(
    Array.from({ length: options.workers }, (_, shard) =>
      new Promise<void>((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { sourceDir, shard, workers: options.workers } });
        worker.on("message", (partial: Totals) => {
          for (const key of Object.keys(totals) as (keyof Totals)[]) {
            totals[key] += partial[key];
          }
        });
        worker.on("error", reject);
        worker.on("exit", (code) => (code ? reject(new Error(`Worker exited ${code}`)) : resolve()));
      }),
    ),
  );
  const totalQueries = totals.strictQueries + totals.edgeQueries;
  const elapsedSeconds = ((Date.now() - start) / 1000).toFixed(1);
  console.log({ ...totals, totalQueries, elapsedSeconds });
  if (totals.strictMisses || totals.strictExtras || totals.edgeMisses || totals.edgeExtras) {
    process.exitCode = 1;
  }
} else {
  const { sourceDir, shard, workers } = workerData as { sourceDir: string; shard: number; workers: number };
  parentPort!.postMessage(await compareShard(sourceDir, shard, workers));
}
