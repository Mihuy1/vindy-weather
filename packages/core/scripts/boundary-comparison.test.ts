import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { meteoalarmSamples } from "../fixtures/boundaries/meteoalarm.ts";
import { createRegionLookup } from "../src/boundaries/lookup.ts";
import { generateBoundaryFiles, type Position, type RegionBoundary } from "./boundary-files.ts";

const IE_DATASET = { id: "ie-counties", version: "1" };
const METEOALARM_DATASET = { id: "meteoalarm-regions", version: "1" };

const donegalPath = fileURLToPath(new URL("../fixtures/boundaries/donegal-islands.geojson", import.meta.url));
const donegalRaw = JSON.parse(readFileSync(donegalPath, "utf8")) as {
  features: [{ geometry: { coordinates: Position[][][] } }];
};
const donegalComponents = donegalRaw.features[0].geometry.coordinates;
const donegalRegions: RegionBoundary[] = [{ code: "EI06", components: donegalComponents }];

function toDecimal(value: number): { coefficient: bigint; exponent: number } {
  const [sig, exp = "0"] = String(value).split("e");
  const [integer, fraction = ""] = sig!.split(".");
  return { coefficient: BigInt(integer + fraction), exponent: Number(exp) - fraction.length };
}

function exactCrossSign(ax: number, ay: number, bx: number, by: number, px: number, py: number): -1 | 0 | 1 {
  const xs = [ax, bx, px].map(toDecimal);
  const ys = [ay, by, py].map(toDecimal);
  const minX = Math.min(...xs.map(({ exponent }) => exponent));
  const minY = Math.min(...ys.map(({ exponent }) => exponent));
  const [aX, bX, pX] = xs.map(({ coefficient, exponent }) => coefficient * 10n ** BigInt(exponent - minX));
  const [aY, bY, pY] = ys.map(({ coefficient, exponent }) => coefficient * 10n ** BigInt(exponent - minY));
  const cross = (bX! - aX!) * (pY! - aY!) - (bY! - aY!) * (pX! - aX!);
  return cross > 0n ? 1 : cross < 0n ? -1 : 0;
}

function independentContains(rings: readonly Position[][], lon: number, lat: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i += 1) {
      let [ax, ay] = ring[i - 1]!;
      let [bx, by] = ring[i]!;
      if (ax > bx || (ax === bx && ay > by)) [ax, ay, bx, by] = [bx, by, ax, ay];
      if (lon < ax || lon > bx) continue;
      if (ax === bx) {
        if (lat >= ay && lat <= by) return true;
        continue;
      }
      if (lon === bx) {
        if (lat === by) return true;
        continue;
      }
      if (lon === ax) {
        if (lat === ay) return true;
        if (lat < ay) inside = !inside;
        continue;
      }
      const sign = exactCrossSign(ax, ay, bx, by, lon, lat);
      if (sign === 0) return true;
      if (sign < 0) inside = !inside;
    }
  }
  return inside;
}

function expectedCodes(regions: readonly RegionBoundary[], lon: number, lat: number): string[] {
  const matches: string[] = [];
  for (const region of regions) {
    if (region.components.some((rings) => independentContains(rings, lon, lat))) {
      matches.push(region.code);
    }
  }
  return matches.sort();
}

function makeLookup(files: ReadonlyMap<string, Uint8Array>, reads?: string[]) {
  return createRegionLookup(async (filePath) => {
    reads?.push(filePath);
    const bytes = files.get(filePath);
    if (!bytes) throw new Error(`Missing tile: ${filePath}`);
    return bytes;
  });
}

describe("comparing boundary tiles with an independent source check", () => {
  it("agrees on small islands, border sides, edges, an extreme vertex, holes, overlaps and negative-longitude tile seams", async () => {
    const ieFiles = generateBoundaryFiles({ dataset: IE_DATASET, regions: donegalRegions });
    const maFiles = generateBoundaryFiles({ dataset: METEOALARM_DATASET, regions: meteoalarmSamples });
    const ieReads: string[] = [];
    const ieLookup = makeLookup(ieFiles, ieReads);
    const maLookup = makeLookup(maFiles);

    const extremeVertex = donegalComponents[1]![0]![1]!;
    const [a, b] = [donegalComponents[1]![0]![17]!, donegalComponents[1]![0]![18]!];

    expect([...(await ieLookup(IE_DATASET, { lat: 54.995, lon: -8.455 }))].sort()).toEqual(["EI06"]);
    expect(ieReads).toEqual(["ie-counties/1/index.bin", "ie-counties/1/109_-17.bin"]);

    const cases = [
      { lookup: ieLookup, dataset: IE_DATASET, regions: donegalRegions, lat: 54.995, lon: -8.455, expected: ["EI06"] },
      { lookup: ieLookup, dataset: IE_DATASET, regions: donegalRegions, lat: 54.994, lon: -8.455, expected: [] },
      { lookup: ieLookup, dataset: IE_DATASET, regions: donegalRegions, lat: 55.0, lon: -8.4575, expected: ["EI06"] },
      { lookup: ieLookup, dataset: IE_DATASET, regions: donegalRegions, lat: 54.80183, lon: -8.5, expected: ["EI06"] },
      { lookup: ieLookup, dataset: IE_DATASET, regions: donegalRegions, lat: extremeVertex[1], lon: extremeVertex[0], expected: ["EI06"] },
      { lookup: ieLookup, dataset: IE_DATASET, regions: donegalRegions, lat: (a![1] + b![1]) / 2, lon: (a![0] + b![0]) / 2, expected: ["EI06"] },
      { lookup: maLookup, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 47.07, lon: 15.44, expected: ["AT601"] },
      { lookup: maLookup, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 47.0, lon: 15.41, expected: ["AT606"] },
      { lookup: maLookup, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 47.02150675820557, lon: 15.455786345035108, expected: ["AT601", "AT606"] },
      { lookup: maLookup, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 48.8566, lon: 2.3522, expected: ["FR067", "FR101"] },
      { lookup: maLookup, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 48.9362, lon: 2.3574, expected: ["FR067"] },
    ];

    for (const sample of cases) {
      const actual = [...(await sample.lookup(sample.dataset, { lat: sample.lat, lon: sample.lon }))].sort();
      const expected = expectedCodes(sample.regions, sample.lon, sample.lat);
      expect(expected).toEqual(sample.expected);
      expect(actual).toEqual(expected);
    }
  });
});
