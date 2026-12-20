import { crc32, indexPath, readIndex, tilePath, type BoundaryDataset } from "../src/boundaries/format.ts";

const BLOCK = 512;

function padded(size: number): number {
  return Math.ceil(size / BLOCK) * BLOCK;
}

function tarHeader(name: string, size: number): Uint8Array {
  if (!/^[\x21-\x7e]{1,100}$/.test(name)) throw new Error(`Not a short ASCII path: ${JSON.stringify(name)}`);
  const header = Buffer.alloc(BLOCK);
  header.write(name, 0);
  header.write("0000644\0", 100);
  header.write("0000000\0", 108);
  header.write("0000000\0", 116);
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  header.write("00000000000\0", 136);
  header.write("        ", 148);
  header.write("0", 156);
  header.write("ustar\x0000", 257);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148);
  return header;
}

export function packBoundaryArchive(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (const name of [...files.keys()].sort()) {
    const bytes = files.get(name)!;
    chunks.push(tarHeader(name, bytes.length), bytes, new Uint8Array(padded(bytes.length) - bytes.length));
  }
  return Buffer.concat([...chunks, new Uint8Array(2 * BLOCK)]);
}

function archiveEntries(archive: Uint8Array): Map<string, Uint8Array> {
  const buffer = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
  const files = new Map<string, Uint8Array>();
  let offset = 0;
  while (buffer[offset]) {
    const name = buffer.toString("latin1", offset, offset + 100).replace(/\0.*$/s, "");
    const size = /^[0-7]{11}/.exec(buffer.toString("latin1", offset + 124, offset + 136));
    if (!size) throw new Error("Boundary archive has an unreadable entry");
    const start = offset + BLOCK;
    const length = Number.parseInt(size[0], 8);
    files.set(name, buffer.subarray(start, start + length));
    offset = start + padded(length);
  }
  if (!buffer.equals(packBoundaryArchive(files))) throw new Error("Boundary archive isn't in the expected tar layout");
  return files;
}

export function readBoundaryArchive(archive: Uint8Array, dataset: BoundaryDataset): Map<string, Uint8Array> {
  const files = archiveEntries(archive);
  const indexBytes = files.get(indexPath(dataset));
  if (!indexBytes) throw new Error(`Boundary archive has no index for ${dataset.id} ${dataset.version}`);
  const { tiles } = readIndex(indexBytes, dataset);
  for (const [tile, { byteLength, checksum }] of tiles) {
    if (!/^-?\d+_-?\d+$/.test(tile)) throw new Error(`Boundary index has an invalid tile name: ${JSON.stringify(tile)}`);
    const bytes = files.get(tilePath(dataset, tile));
    if (bytes?.length !== byteLength || crc32(bytes) !== checksum) {
      throw new Error(`Boundary archive has a missing or corrupt tile: ${tile}`);
    }
  }
  if (files.size !== tiles.size + 1) throw new Error("Boundary archive has files that aren't in its index");
  return files;
}
