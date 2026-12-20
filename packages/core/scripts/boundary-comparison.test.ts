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

function expectedCodes(regions: readonly RegionBoundary[], lon: number, lat: number): Set<string> {
  const matches = new Set<string>();
  for (const region of regions) {
    if (region.components.some((rings) => independentContains(rings, lon, lat))) {
      matches.add(region.code);
    }
  }
  return matches;
}

async function comparePoint(
  files: ReadonlyMap<string, Uint8Array>,
  dataset: { id: string; version: string },
  sourceRegions: readonly RegionBoundary[],
  lat: number,
  lon: number,
) {
  const lookup = createRegionLookup(async (filePath) => {
    const bytes = files.get(filePath);
    if (!bytes) throw new Error(`Missing tile: ${filePath}`);
    return bytes;
  });
  const actual = await lookup(dataset, { lat, lon });
  const expected = expectedCodes(sourceRegions, lon, lat);
  return {
    expected: [...expected].sort(),
    actual: [...actual].sort(),
    missing: [...expected].filter((code) => !actual.has(code)).sort(),
    extra: [...actual].filter((code) => !expected.has(code)).sort(),
  };
}

describe("comparing boundary tiles with an independent source check", () => {
  it("agrees on small islands, border sides, edges, vertices, holes, overlaps and negative-longitude tile seams", async () => {
    const ieFiles = generateBoundaryFiles({ dataset: IE_DATASET, regions: donegalRegions });
    const maFiles = generateBoundaryFiles({ dataset: METEOALARM_DATASET, regions: meteoalarmSamples });
    const edgeVertex = donegalComponents[1]![0]![0]!;
    const [a, b] = [donegalComponents[1]![0]![17]!, donegalComponents[1]![0]![18]!];

    const cases: {
      files: ReadonlyMap<string, Uint8Array>;
      dataset: { id: string; version: string };
      regions: readonly RegionBoundary[];
      lat: number;
      lon: number;
      expected: string[];
    }[] = [
      { files: ieFiles, dataset: IE_DATASET, regions: donegalRegions, lat: 54.995, lon: -8.455, expected: ["EI06"] },
      { files: ieFiles, dataset: IE_DATASET, regions: donegalRegions, lat: 54.994, lon: -8.455, expected: [] },
      { files: ieFiles, dataset: IE_DATASET, regions: donegalRegions, lat: 55.0, lon: -8.4575, expected: ["EI06"] },
      { files: ieFiles, dataset: IE_DATASET, regions: donegalRegions, lat: 54.80183, lon: -8.5, expected: ["EI06"] },
      { files: ieFiles, dataset: IE_DATASET, regions: donegalRegions, lat: edgeVertex[1], lon: edgeVertex[0], expected: ["EI06"] },
      { files: ieFiles, dataset: IE_DATASET, regions: donegalRegions, lat: (a![1] + b![1]) / 2, lon: (a![0] + b![0]) / 2, expected: ["EI06"] },
      { files: maFiles, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 47.07, lon: 15.44, expected: ["AT601"] },
      { files: maFiles, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 47.0, lon: 15.41, expected: ["AT606"] },
      { files: maFiles, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 47.02150675820557, lon: 15.455786345035108, expected: ["AT601", "AT606"] },
      { files: maFiles, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 48.8566, lon: 2.3522, expected: ["FR067", "FR101"] },
      { files: maFiles, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 48.9362, lon: 2.3574, expected: ["FR067"] },
      { files: maFiles, dataset: METEOALARM_DATASET, regions: meteoalarmSamples, lat: 43.823235, lon: 15.5137, expected: ["HR023"] },
    ];

    for (const sample of cases) {
      expect(await comparePoint(sample.files, sample.dataset, sample.regions, sample.lat, sample.lon)).toEqual({
        expected: sample.expected,
        actual: sample.expected,
        missing: [],
        extra: [],
      });
    }
  });

  it("reports a missing area when a small island is dropped from the tiles", async () => {
    const withoutIsland = generateBoundaryFiles({
      dataset: IE_DATASET,
      regions: [{ code: "EI06", components: donegalComponents.filter((_, index) => index !== 1) }],
    });
    expect(await comparePoint(withoutIsland, IE_DATASET, donegalRegions, 54.995, -8.455)).toEqual({
      expected: ["EI06"],
      actual: [],
      missing: ["EI06"],
      extra: [],
    });
  });

  it("reports missing and extra areas when a boundary is shifted", async () => {
    const shifted = generateBoundaryFiles({
      dataset: IE_DATASET,
      regions: [
        {
          code: "EI06",
          components: donegalComponents.map((polygon) =>
            polygon.map((ring) => ring.map(([lon, lat]): Position => [lon + 0.0005, lat])),
          ),
        },
      ],
    });
    expect(await comparePoint(shifted, IE_DATASET, donegalRegions, 54.996488, -8.458633)).toEqual({
      expected: ["EI06"],
      actual: [],
      missing: ["EI06"],
      extra: [],
    });
    expect(await comparePoint(shifted, IE_DATASET, donegalRegions, 54.994653, -8.451803)).toEqual({
      expected: [],
      actual: ["EI06"],
      missing: [],
      extra: ["EI06"],
    });
  });
});
