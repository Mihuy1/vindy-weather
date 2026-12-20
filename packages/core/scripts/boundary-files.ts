import {
  BOUNDARY_FORMAT_VERSION,
  BOUNDARY_MAGIC,
  crc32,
  INDEX_KIND,
  indexPath,
  TILE_KIND,
  tileCell,
  tileName,
  tilePath,
  type BoundaryDataset,
} from "../src/boundaries/format.ts";

export type Position = [lon: number, lat: number];

export interface RegionBoundary {
  code: string;
  components: Position[][][];
}

class Writer {
  private readonly chunks: Uint8Array[] = [];

  private number(size: number, write: (view: DataView) => void): this {
    const chunk = new Uint8Array(size);
    write(new DataView(chunk.buffer));
    return this.bytes(chunk);
  }

  bytes(chunk: Uint8Array): this {
    this.chunks.push(chunk);
    return this;
  }

  u8(value: number): this {
    return this.number(1, (view) => view.setUint8(0, value));
  }

  u32(value: number): this {
    return this.number(4, (view) => view.setUint32(0, value, true));
  }

  f64(value: number): this {
    return this.number(8, (view) => view.setFloat64(0, value, true));
  }

  text(value: string): this {
    if (!/^[\x21-\x7e]{1,255}$/.test(value)) throw new Error(`Not a short ASCII name: ${JSON.stringify(value)}`);
    return this.u8(value.length).bytes(new TextEncoder().encode(value));
  }

  header(kind: number, { id, version }: BoundaryDataset): this {
    return this.bytes(new TextEncoder().encode(BOUNDARY_MAGIC)).u8(BOUNDARY_FORMAT_VERSION).u8(kind).text(id).text(version);
  }

  done(): Uint8Array {
    return new Uint8Array(Buffer.concat(this.chunks));
  }
}

function checkRing(ring: Position[], code: string): void {
  const first = ring[0];
  const last = ring.at(-1);
  if (!first || !last || ring.length < 4 || first[0] !== last[0] || first[1] !== last[1]) {
    throw new Error(`${code} has a ring that isn't closed`);
  }
  for (const [lon, lat] of ring) {
    if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) throw new Error(`${code} has a position outside the world`);
  }
}

function componentBytes(code: string, rings: Position[][]) {
  if (rings.length === 0) throw new Error(`${code} has a component without rings`);
  let [west, south] = [Infinity, Infinity];
  let [east, north] = [-Infinity, -Infinity];
  const geometry = new Writer().u32(rings.length);
  for (const ring of rings) {
    checkRing(ring, code);
    geometry.u32(ring.length);
    for (const [lon, lat] of ring) {
      geometry.f64(lon).f64(lat);
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  const body = geometry.done();
  const bytes = new Writer().text(code).f64(south).f64(north).f64(west).f64(east).u32(body.length).bytes(body).done();
  return { bytes, south, north, west, east };
}

export function generateBoundaryFiles({
  dataset,
  regions,
  tilesPerDegree = 2,
}: {
  dataset: BoundaryDataset;
  regions: RegionBoundary[];
  tilesPerDegree?: number;
}): Map<string, Uint8Array> {
  if (!Number.isInteger(tilesPerDegree) || tilesPerDegree < 1 || tilesPerDegree > 255) {
    throw new RangeError("tilesPerDegree must be an integer from 1 to 255");
  }

  const codes = new Set<string>();
  const tiles = new Map<string, Uint8Array[]>();
  for (const { code, components } of regions) {
    if (codes.has(code)) throw new Error(`${code} is listed twice`);
    if (components.length === 0) throw new Error(`${code} has no components`);
    codes.add(code);
    for (const rings of components) {
      const { bytes, south, north, west, east } = componentBytes(code, rings);
      for (let lat = tileCell(south, tilesPerDegree); lat <= tileCell(north, tilesPerDegree); lat += 1) {
        for (let lon = tileCell(west, tilesPerDegree); lon <= tileCell(east, tilesPerDegree); lon += 1) {
          const name = tileName(lat, lon);
          const components = tiles.get(name);
          if (components) components.push(bytes);
          else tiles.set(name, [bytes]);
        }
      }
    }
  }

  const files = new Map<string, Uint8Array>();
  const index = new Writer().header(INDEX_KIND, dataset).u8(tilesPerDegree).u32(codes.size);
  for (const code of codes) index.text(code);
  index.u32(tiles.size);
  for (const [name, components] of tiles) {
    const tile = new Writer().header(TILE_KIND, dataset).text(name).u32(components.length);
    for (const component of components) tile.bytes(component);
    const bytes = tile.done();
    files.set(tilePath(dataset, name), bytes);
    index.text(name).u32(bytes.length).u32(crc32(bytes));
  }
  const body = index.done();
  files.set(indexPath(dataset), new Writer().bytes(body).u32(crc32(body)).done());
  return files;
}
