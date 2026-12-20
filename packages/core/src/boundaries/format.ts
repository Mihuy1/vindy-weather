import type { Coordinates } from "../types.ts";

export interface BoundaryDataset {
  id: string;
  version: string;
}

export interface IndexedTile {
  byteLength: number;
  checksum: number;
}

export interface BoundaryIndex {
  tilesPerDegree: number;
  codes: ReadonlySet<string>;
  tiles: ReadonlyMap<string, IndexedTile>;
}

export const BOUNDARY_FORMAT_VERSION = 1;
export const BOUNDARY_MAGIC = "VNDB";
export const INDEX_KIND = 0;
export const TILE_KIND = 1;

export function indexPath({ id, version }: BoundaryDataset): string {
  return `${id}/${version}/index.bin`;
}

export function tilePath({ id, version }: BoundaryDataset, tile: string): string {
  return `${id}/${version}/${tile}.bin`;
}

export function tileCell(degrees: number, tilesPerDegree: number): number {
  return Math.floor(degrees * tilesPerDegree);
}

export function tileName(latCell: number, lonCell: number): string {
  return `${latCell}_${lonCell}`;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

class Reader {
  private readonly view: DataView;
  private offset = 0;

  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private advance(length: number): number {
    const start = this.offset;
    if (start + length > this.view.byteLength) throw new Error("Boundary file ends too early");
    this.offset += length;
    return start;
  }

  u8(): number {
    return this.view.getUint8(this.advance(1));
  }

  u32(): number {
    return this.view.getUint32(this.advance(4), true);
  }

  f64(): number {
    return this.view.getFloat64(this.advance(8), true);
  }

  ascii(length: number): string {
    let value = "";
    for (let i = 0; i < length; i += 1) value += String.fromCharCode(this.u8());
    return value;
  }

  text(): string {
    return this.ascii(this.u8());
  }

  skip(length: number): void {
    this.advance(length);
  }

  end(): void {
    if (this.offset !== this.view.byteLength) throw new Error("Boundary file has unexpected trailing data");
  }
}

function readHeader(reader: Reader, kind: number, dataset: BoundaryDataset): void {
  if (reader.ascii(BOUNDARY_MAGIC.length) !== BOUNDARY_MAGIC) throw new Error("Not a boundary file");
  const format = reader.u8();
  if (format !== BOUNDARY_FORMAT_VERSION) throw new Error(`Unsupported boundary format ${format}`);
  if (reader.u8() !== kind) throw new Error("Wrong kind of boundary file");
  const id = reader.text();
  const version = reader.text();
  if (id !== dataset.id || version !== dataset.version) {
    throw new Error(`Boundary file is for ${id} ${version}, not ${dataset.id} ${dataset.version}`);
  }
}

export function readIndex(bytes: Uint8Array, dataset: BoundaryDataset): BoundaryIndex {
  const reader = new Reader(bytes);
  readHeader(reader, INDEX_KIND, dataset);
  const body = bytes.subarray(0, bytes.length - 4);
  if (new Reader(bytes.subarray(body.length)).u32() !== crc32(body)) throw new Error("Boundary index is corrupt");

  const tilesPerDegree = reader.u8();
  if (tilesPerDegree === 0) throw new Error("Boundary index records zero tiles per degree");
  const codes = new Set<string>();
  for (let remaining = reader.u32(); remaining > 0; remaining -= 1) codes.add(reader.text());
  const tiles = new Map<string, IndexedTile>();
  for (let remaining = reader.u32(); remaining > 0; remaining -= 1) {
    tiles.set(reader.text(), { byteLength: reader.u32(), checksum: reader.u32() });
  }
  reader.skip(4);
  reader.end();
  return { tilesPerDegree, codes, tiles };
}

export function regionsInTile(
  bytes: Uint8Array,
  dataset: BoundaryDataset,
  tile: string,
  expected: IndexedTile,
  { lat, lon }: Coordinates,
): Set<string> {
  const reader = new Reader(bytes);
  readHeader(reader, TILE_KIND, dataset);
  if (reader.text() !== tile) throw new Error("Boundary file is for another tile");
  if (bytes.length !== expected.byteLength || crc32(bytes) !== expected.checksum) {
    throw new Error("Boundary tile is corrupt");
  }

  const matches = new Set<string>();
  for (let remaining = reader.u32(); remaining > 0; remaining -= 1) {
    const code = reader.text();
    const south = reader.f64();
    const north = reader.f64();
    const west = reader.f64();
    const east = reader.f64();
    const byteLength = reader.u32();
    if (matches.has(code) || lat < south || lat > north || lon < west || lon > east) {
      reader.skip(byteLength);
    } else if (componentContains(reader, lat, lon)) {
      matches.add(code);
    }
  }
  reader.end();
  return matches;
}

function componentContains(reader: Reader, lat: number, lon: number): boolean {
  let inside = false;
  let onBoundary = false;
  for (let rings = reader.u32(); rings > 0; rings -= 1) {
    const points = reader.u32();
    let fromLon = reader.f64();
    let fromLat = reader.f64();
    for (let i = 1; i < points; i += 1) {
      const toLon = reader.f64();
      const toLat = reader.f64();
      const position = relativeToEdge(fromLat, fromLon, toLat, toLon, lat, lon);
      if (position === "on") onBoundary = true;
      else if (position === "west") inside = !inside;
      fromLon = toLon;
      fromLat = toLat;
    }
  }
  return onBoundary || inside;
}

function relativeToEdge(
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
