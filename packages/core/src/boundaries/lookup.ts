import { BoundariesUnavailableError } from "../errors.ts";
import type { Coordinates } from "../types.ts";
import {
  indexPath,
  readIndex,
  regionsInTile,
  tileCell,
  tileName,
  tilePath,
  type BoundaryDataset,
  type BoundaryIndex,
} from "./format.ts";

export type BoundaryFileReader = (path: string) => Promise<Uint8Array>;

export type RegionLookup = (
  dataset: BoundaryDataset,
  coordinates: Coordinates,
  requiredCodes?: Iterable<string>,
) => Promise<ReadonlySet<string>>;

export function createRegionLookup(readFile: BoundaryFileReader): RegionLookup {
  const indexes = new Map<string, BoundaryIndex>();

  async function loadIndex(dataset: BoundaryDataset): Promise<BoundaryIndex> {
    const path = indexPath(dataset);
    const known = indexes.get(path);
    if (known) return known;
    const index = readIndex(await readFile(path), dataset);
    indexes.set(path, index);
    return index;
  }

  return async function regionsAt(dataset, coordinates, requiredCodes = []) {
    try {
      const index = await loadIndex(dataset);
      const unknown = [...requiredCodes].filter((code) => !index.codes.has(code));
      if (unknown.length > 0) throw new Error(`Unknown region codes: ${unknown.join(", ")}`);

      const tile = tileName(
        tileCell(coordinates.lat, index.tilesPerDegree),
        tileCell(coordinates.lon, index.tilesPerDegree),
      );
      const expected = index.tiles.get(tile);
      if (!expected) return new Set();
      return regionsInTile(await readFile(tilePath(dataset, tile)), dataset, tile, expected, coordinates);
    } catch (cause) {
      throw new BoundariesUnavailableError(dataset, { cause });
    }
  };
}
