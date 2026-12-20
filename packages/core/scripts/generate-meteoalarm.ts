import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { polygonContains } from "../src/boundaries/geometry.ts";
import { METEOALARM_COUNTRIES } from "../src/meteoalarm/countries.ts";
import { isSea } from "../src/meteoalarm/sea.ts";
import type { Position, RegionBoundary } from "./boundary-files.ts";
import { packAndPinBoundaryRelease, sha256 } from "./boundary-releases.ts";

const DEFAULT_SNAPSHOT = "2026_11_13";
const GITLAB_FILES_URL = "https://gitlab.com/api/v4/projects/72863924/repository/files";
const OSM_POLYGONS_URL = "https://polygons.openstreetmap.fr/get_geojson.py";

interface SmallState {
  country: string;
  region: string;
  relation: number;
  flag: "monaco" | "san-marino" | "vatican";
  defaultFile: string;
}

const SMALL_STATES: readonly SmallState[] = [
  { country: "MC", region: "FR029", relation: 1124039, flag: "monaco", defaultFile: "osm-1124039.geojson" },
  { country: "SM", region: "IT008", relation: 54624, flag: "san-marino", defaultFile: "osm-54624.geojson" },
  { country: "VA", region: "IT012", relation: 36989, flag: "vatican", defaultFile: "osm-36989.geojson" },
];

const SMALL_STATE_COUNTRIES = new Set(SMALL_STATES.map(({ country }) => country));

const REGION_CODE_COUNTRIES = new Set(
  METEOALARM_COUNTRIES
    .filter(({ country, polygonOnly }) => !polygonOnly && !SMALL_STATE_COUNTRIES.has(country))
    .map(({ country }) => country),
);

export interface ReviewedInvalidComponent {
  code: string;
  componentIndex: number;
  sha256: string;
  reason: string;
}

export const REVIEWED_SELF_INTERSECTIONS: readonly ReviewedInvalidComponent[] = [
  {
    code: "AT320",
    componentIndex: 0,
    sha256: "b0b37a27f2bae17b17e8942bc7142f1201a50b8bcfb29b808a4eee08960dfa1a",
    reason: "Zero-area spike foldback at v1116-v1118 in Scheibbs",
  },
  {
    code: "CZ04103",
    componentIndex: 0,
    sha256: "0bf7faf84675216310f1f700075cda33c4e1b338cbc1b594b7501622e0b4a55d",
    reason: "Bridged inner enclave loop (Ostrov exclave) excluded by even-odd parity",
  },
  {
    code: "CZ04106",
    componentIndex: 0,
    sha256: "689f0fa80decf1812891876dad4023ac54ef650600f3ef629c8d9139a53aa267",
    reason: "Bridged exterior exclave lobe included by even-odd parity",
  },
  {
    code: "CZ04207",
    componentIndex: 0,
    sha256: "6d00de806d76694864ab66f802031207e98a256559bcaf0f9378d6a1053c8da0",
    reason: "Bridged exterior lobe and pinched inner enclave handled by even-odd parity",
  },
  {
    code: "CZ04211",
    componentIndex: 0,
    sha256: "22e80ab954484e1cfbbfdb3f5bc73302e717b39547bf80aec7493a80f978855e",
    reason: "Pinched exterior lobe with repeated closing vertex handled by even-odd parity",
  },
  {
    code: "CZ04216",
    componentIndex: 0,
    sha256: "115495b0ff05aaec52b362f8f048ec8a85c972bfb6d46a90b5393bbc06119abb",
    reason: "Bridged inner enclave loop (Louny exclave) excluded by even-odd parity",
  },
  {
    code: "CZ06206",
    componentIndex: 0,
    sha256: "dfe7acbe710f2db112b7f8a8520b1116e239a679b7b9d694f94f9d0bc5cde6e1",
    reason: "Bridged exterior exclave lobe included by even-odd parity",
  },
  {
    code: "CZ06210",
    componentIndex: 0,
    sha256: "878706d7194690f6207287296c1851a4fe1e8145f737b66287d0912b6ff63aeb",
    reason: "Bridged inner enclave loop (Hodonín exclave) excluded by even-odd parity",
  },
  {
    code: "CZ06216",
    componentIndex: 0,
    sha256: "851be95e5362a3e0a54c6dfd5aa7a1000093e7f47bad9d295cc3002ef200cf59",
    reason: "Three bridged/pinched exterior lobes included by even-odd parity",
  },
  {
    code: "DK001",
    componentIndex: 1,
    sha256: "c3f6184b773808766019e2d5ff658d7a8b70127f1facdb977e297db00f0a4cb4",
    reason: "Pinched inner water loop at Limfjord excluded by even-odd parity",
  },
  {
    code: "HR019",
    componentIndex: 17,
    sha256: "bf472ee1ab4e260c4acc09d78098368ead949c498cefb0f0b7f0493087f8085e",
    reason: "Two-edge coastal bowtie crossing in Ličko-senjska županija",
  },
  {
    code: "HR022",
    componentIndex: 0,
    sha256: "2a1f296e2d097e1796463a66864facb5811f8c36906efaebc80b9ae3e8bdfe89",
    reason: "Zero-area spike foldback at v309-v311 in Brodsko-posavska županija",
  },
  {
    code: "HR023",
    componentIndex: 60,
    sha256: "fddc2be2fd2a85e1e0df6f3333e72b4739ef54e95731640c6c19ff0b487eb699",
    reason: "Two-edge island bowtie crossing in Zadarska županija",
  },
  {
    code: "HR023",
    componentIndex: 209,
    sha256: "85dab8633b52a78e168f9ec377c5bc3e2d7bb69784803dc93141a0587d8baf6b",
    reason: "Three-edge island crossing in Zadarska županija",
  },
  {
    code: "HR023",
    componentIndex: 231,
    sha256: "1eb5e0e54146d285d1ba81a42918d54945e3392d808a903f9807eda9ecf54fb2",
    reason: "Coastal vertex v2665 touching opposite shoreline edge e2652",
  },
  {
    code: "HR028",
    componentIndex: 90,
    sha256: "284ba74025e5c6d5fd57e6dbcac5f73b17c256bfdd990f1c6837469d05edce79",
    reason: "Coastal pinch loop and zero-area spike foldback in Istarska županija",
  },
  {
    code: "HR029",
    componentIndex: 89,
    sha256: "f476b836cfcfdc18ede04595badfefcfedbb6512c12b418852d34daab506c816",
    reason: "Two-edge island bowtie crossing in Dubrovačko-neretvanska županija",
  },
  {
    code: "MD006",
    componentIndex: 0,
    sha256: "6b94b0583657d4dce0c7838d2fca7d9f5a9d6713e88002d4bb1ac4187141bb84",
    reason: "Two-edge border bowtie crossing in Soroca",
  },
  {
    code: "PL0403",
    componentIndex: 0,
    sha256: "56c1a346a6e3c953ec37d1a9ebdbe9aeb8dfac5331fbc0441ddfcf7f5c5b9c08",
    reason: "Pinched inner enclave loop (Bydgoszcz) excluded by even-odd parity",
  },
];

interface Feature {
  properties: { country: string; code: string };
  geometry:
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] };
}

export interface InvalidComponentFinding {
  code: string;
  componentIndex: number;
  sha256: string;
  details: string[];
}

function toDecimal(value: number): { coefficient: bigint; exponent: number } {
  const [significand, exponent = "0"] = String(value).split("e");
  const [integer, fraction = ""] = significand!.split(".");
  return { coefficient: BigInt(integer + fraction), exponent: Number(exponent) - fraction.length };
}

function orient2d(a: Position, b: Position, c: Position): -1 | 0 | 1 {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const cax = c[0] - a[0];
  const cay = c[1] - a[1];
  const left = bax * cay;
  const right = bay * cax;
  const det = left - right;
  const scale = Math.max(
    Math.abs(a[0]), Math.abs(b[0]), Math.abs(c[0]),
    Math.abs(a[1]), Math.abs(b[1]), Math.abs(c[1]),
  );
  const diffError = 4 * (Number.EPSILON * scale + Number.MIN_VALUE);
  const productError = diffError * (Math.abs(bax) + Math.abs(bay) + Math.abs(cax) + Math.abs(cay) + 2 * diffError);
  const arithmeticError = Number.EPSILON * (Math.abs(left) + Math.abs(right));
  const uncertainty = 2 * (productError + arithmeticError) + 4 * Number.MIN_VALUE;
  if (Math.abs(det) > uncertainty) return det > 0 ? 1 : -1;

  const xs = [a[0], b[0], c[0]].map(toDecimal);
  const ys = [a[1], b[1], c[1]].map(toDecimal);
  const scaleX = Math.min(...xs.map(({ exponent }) => exponent));
  const scaleY = Math.min(...ys.map(({ exponent }) => exponent));
  const [ax, bx, cx] = xs.map(({ coefficient, exponent }) => coefficient * 10n ** BigInt(exponent - scaleX));
  const [ay, by, cy] = ys.map(({ coefficient, exponent }) => coefficient * 10n ** BigInt(exponent - scaleY));
  const exact = (bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!);
  return exact > 0n ? 1 : exact < 0n ? -1 : 0;
}

function onSegmentBox(p: Position, a: Position, b: Position): boolean {
  return (
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1])
  );
}

function segmentRelation(a: Position, b: Position, c: Position, d: Position): "none" | "proper" | "overlap" | "touch" {
  if (
    Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
    Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
    Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
    Math.max(c[1], d[1]) < Math.min(a[1], b[1])
  ) {
    return "none";
  }
  const o1 = orient2d(a, b, c);
  const o2 = orient2d(a, b, d);
  const o3 = orient2d(c, d, a);
  const o4 = orient2d(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return "proper";
  if (o1 === 0 && o2 === 0) {
    const loX = Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0]));
    const hiX = Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0]));
    const loY = Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1]));
    const hiY = Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1]));
    if (loX < hiX || loY < hiY) return "overlap";
    return loX === hiX && loY === hiY ? "touch" : "none";
  }
  if ((o1 === 0 && onSegmentBox(c, a, b)) || (o2 === 0 && onSegmentBox(d, a, b))) return "touch";
  if ((o3 === 0 && onSegmentBox(a, c, d)) || (o4 === 0 && onSegmentBox(b, c, d))) return "touch";
  return "none";
}

function componentDigest(rings: Position[][]): string {
  return createHash("sha256").update(JSON.stringify(rings)).digest("hex");
}

function ringFindings(ring: Position[], ringIndex: number): string[] {
  const details: string[] = [];
  const edgeCount = ring.length - 1;
  let proper = 0;
  let overlap = 0;
  let touch = 0;
  let foldback = 0;

  for (let i = 0; i < edgeCount; i += 1) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    const c = ring[((i + 1) % edgeCount) + 1]!;
    if (orient2d(a, b, c) === 0) {
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (dot < 0) foldback += 1;
    }
  }

  for (let i = 0; i < edgeCount; i += 1) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    const minX = Math.min(a[0], b[0]);
    const maxX = Math.max(a[0], b[0]);
    const minY = Math.min(a[1], b[1]);
    const maxY = Math.max(a[1], b[1]);
    for (let j = i + 2; j < edgeCount; j += 1) {
      if (i === 0 && j === edgeCount - 1) continue;
      const c = ring[j]!;
      const d = ring[j + 1]!;
      if (
        maxX < Math.min(c[0], d[0]) ||
        Math.max(c[0], d[0]) < minX ||
        maxY < Math.min(c[1], d[1]) ||
        Math.max(c[1], d[1]) < minY
      ) {
        continue;
      }
      const relation = segmentRelation(a, b, c, d);
      if (relation === "proper") proper += 1;
      else if (relation === "overlap") overlap += 1;
      else if (relation === "touch") touch += 1;
    }
  }

  if (proper > 0) details.push(`ring ${ringIndex}: ${proper} proper crossing(s)`);
  if (overlap > 0) details.push(`ring ${ringIndex}: ${overlap} collinear overlap(s)`);
  if (touch > 0) details.push(`ring ${ringIndex}: ${touch} non-adjacent touch(es)`);
  if (foldback > 0) details.push(`ring ${ringIndex}: ${foldback} adjacent foldback(s)`);
  return details;
}

function strictlyInside([lon, lat]: Position, ring: Position[]): boolean {
  const outer = ring.map(([x, y]): [number, number] => [y, x]);
  return polygonContains({ outer }, { lat, lon }) && !ring.slice(1).some((end, i) =>
    onSegmentBox([lon, lat], ring[i]!, end) && orient2d(ring[i]!, end, [lon, lat]) === 0,
  );
}

function ringToRingFindings(rings: Position[][]): string[] {
  if (rings.length <= 1) return [];
  const details: string[] = [];
  const outer = rings[0]!.map(([lon, lat]): [number, number] => [lat, lon]);
  for (let r = 1; r < rings.length; r += 1) {
    const [lon, lat] = rings[r]![0]!;
    if (!polygonContains({ outer }, { lat, lon })) {
      details.push(`hole ${r} lies outside outer ring`);
    }
  }

  for (let r1 = 0; r1 < rings.length; r1 += 1) {
    const ring1 = rings[r1]!;
    for (let r2 = r1 + 1; r2 < rings.length; r2 += 1) {
      const ring2 = rings[r2]!;
      let proper = 0;
      let overlap = 0;
      const touchPoints = new Set<string>();
      for (let i = 0; i < ring1.length - 1; i += 1) {
        const a = ring1[i]!;
        const b = ring1[i + 1]!;
        for (let j = 0; j < ring2.length - 1; j += 1) {
          const c = ring2[j]!;
          const d = ring2[j + 1]!;
          const relation = segmentRelation(a, b, c, d);
          if (relation === "proper") proper += 1;
          else if (relation === "overlap") overlap += 1;
          else if (relation === "touch") {
            for (const p of [a, b, c, d]) {
              if (onSegmentBox(p, a, b) && onSegmentBox(p, c, d) && orient2d(a, b, p) === 0 && orient2d(c, d, p) === 0) {
                touchPoints.add(`${p[0]},${p[1]}`);
              }
            }
          }
        }
      }
      if (proper > 0) details.push(`rings ${r1}-${r2}: ${proper} proper crossing(s)`);
      if (overlap > 0) details.push(`rings ${r1}-${r2}: ${overlap} collinear overlap(s)`);
      if (r1 === 0 && touchPoints.size > 0) details.push(`outer ring touches hole ${r2} at ${touchPoints.size} point(s)`);
      if (r1 > 0 && touchPoints.size > 1) details.push(`holes ${r1}-${r2} touch at ${touchPoints.size} points`);
      if (r1 > 0 && (ring1.some((p) => strictlyInside(p, ring2)) || ring2.some((p) => strictlyInside(p, ring1)))) {
        details.push(`holes ${r1}-${r2} are nested or overlap`);
      }
    }
  }
  return details;
}

export function findInvalidComponents(regions: readonly RegionBoundary[]): InvalidComponentFinding[] {
  const findings: InvalidComponentFinding[] = [];
  for (const { code, components } of regions) {
    for (let componentIndex = 0; componentIndex < components.length; componentIndex += 1) {
      const rings = components[componentIndex]!;
      const details = [
        ...rings.flatMap((ring, ringIndex) => ringFindings(ring, ringIndex)),
        ...ringToRingFindings(rings),
      ];
      if (details.length > 0) {
        findings.push({ code, componentIndex, sha256: componentDigest(rings), details });
      }
    }
  }
  return findings;
}

export function verifyReviewedSelfIntersections(
  regions: readonly RegionBoundary[],
  reviewed: readonly ReviewedInvalidComponent[] = REVIEWED_SELF_INTERSECTIONS,
): InvalidComponentFinding[] {
  const byKey = new Map(reviewed.map((entry) => [`${entry.code}#${entry.componentIndex}`, entry]));
  const findings = findInvalidComponents(regions);
  const unreviewed = findings.filter(({ code, componentIndex, sha256: digest }) => {
    const known = byKey.get(`${code}#${componentIndex}`);
    return !known || known.sha256 !== digest;
  });
  if (unreviewed.length > 0) {
    const report = unreviewed
      .map(({ code, componentIndex, sha256: digest, details }) =>
        `  - ${code} component ${componentIndex} (${digest}): ${details.join("; ")}`,
      )
      .join("\n");
    throw new Error(`Unreviewed invalid MeteoAlarm boundary geometry detected:\n${report}`);
  }
  return findings;
}

function geometryComponents(geometry: Feature["geometry"], label: string): Position[][][] {
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  throw new Error(`${label} isn't a polygon`);
}

function renderRegionCodes(codes: readonly string[], aliases: ReadonlyMap<string, string>): string {
  const codeLines = codes.map((code) => `  ${JSON.stringify(code)},`);
  const aliasLines = [...aliases].map((row) => `  ${JSON.stringify(row)},`);
  return `export const METEOALARM_REGION_CODES: ReadonlySet<string> = new Set([\n${codeLines.join("\n")}\n]);\n\nexport const METEOALARM_ALIASES: ReadonlyMap<string, string> = new Map([\n${aliasLines.join("\n")}\n]);\n`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      "source-dir": { type: "string" },
      geocodes: { type: "string" },
      aliases: { type: "string" },
      monaco: { type: "string" },
      "san-marino": { type: "string" },
      vatican: { type: "string" },
      retrieved: { type: "string" },
      version: { type: "string" },
      snapshot: { type: "string", default: DEFAULT_SNAPSHOT },
      manifest: { type: "string", default: fileURLToPath(new URL("../src/boundaries/manifest.json", import.meta.url)) },
      cache: { type: "string", default: fileURLToPath(new URL("../boundary-cache", import.meta.url)) },
      "codes-out": {
        type: "string",
        default: fileURLToPath(new URL("../src/meteoalarm/region-codes.ts", import.meta.url)),
      },
    },
  });

  const fromDir = (file: string) => (values["source-dir"] ? path.join(values["source-dir"], file) : undefined);
  const geocodesPath = values.geocodes ?? fromDir("geocodes.json");
  const aliasesPath = values.aliases ?? fromDir("aliases.csv");
  const retrieved = values.retrieved;
  const version = values.version;
  const snapshot = values.snapshot;
  if (!geocodesPath || !aliasesPath || !retrieved || !version) {
    throw new Error(
      "Usage: generate-meteoalarm.ts --source-dir <dir> --retrieved <YYYY-MM-DD> --version <version> [--snapshot 2026_11_13] (or pass --geocodes, --aliases, --monaco, --san-marino, --vatican)",
    );
  }

  const geocodesBytes = await readFile(geocodesPath);
  const aliasesBytes = await readFile(aliasesPath);
  const { features } = JSON.parse(geocodesBytes.toString("utf8")) as { features: Feature[] };
  const csv = aliasesBytes.toString("utf8");

  const regionMap = new Map<string, Position[][][]>();
  for (const { properties: { country, code }, geometry } of features) {
    if (!REGION_CODE_COUNTRIES.has(country) || isSea(code)) continue;
    const components = geometryComponents(geometry, code);
    if (components.length === 0 || regionMap.has(code)) throw new Error(`Invalid or repeated region ${code}`);
    regionMap.set(code, components);
  }
  for (const country of REGION_CODE_COUNTRIES) {
    if (![...regionMap.keys()].some((code) => code.startsWith(country))) {
      throw new Error(`No region shapes for ${country}`);
    }
  }

  const sources = [
    {
      url: `${GITLAB_FILES_URL}/MeteoAlarm_Geocodes_${snapshot}.json/raw?ref=master`,
      retrieved,
      sha256: sha256(geocodesBytes),
    },
    {
      url: `${GITLAB_FILES_URL}/MeteoAlarm_Geocodes-Aliases_${snapshot}.csv/raw?ref=master`,
      retrieved,
      sha256: sha256(aliasesBytes),
    },
  ];

  for (const smallState of SMALL_STATES) {
    const filePath = values[smallState.flag] ?? fromDir(smallState.defaultFile);
    if (!filePath) throw new Error(`Missing --${smallState.flag} source file for ${smallState.country}`);
    const bytes = await readFile(filePath);
    const region = regionMap.get(smallState.region);
    if (!region) throw new Error(`No region ${smallState.region} for ${smallState.country}`);
    const geometry = JSON.parse(bytes.toString("utf8")) as Feature["geometry"];
    region.push(...geometryComponents(geometry, smallState.country));
    sources.push({
      url: `${OSM_POLYGONS_URL}?id=${smallState.relation}&params=0`,
      retrieved,
      sha256: sha256(bytes),
    });
  }

  const regions: RegionBoundary[] = [...regionMap.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([code, components]) => ({ code, components }));

  const findings = verifyReviewedSelfIntersections(regions);

  const aliasEntries: [string, string][] = [];
  for (const row of csv.trim().split(/\r?\n/).slice(1)) {
    const [code, value, name] = row.split(",");
    if (!code || !value || !name) throw new Error(`Invalid alias ${row}`);
    if (regionMap.has(code) || (isSea(code) && REGION_CODE_COUNTRIES.has(code.slice(0, 2)))) {
      aliasEntries.push([`${name}:${value}`, code]);
    }
  }
  const aliases = new Map(aliasEntries.sort(([a], [b]) => (a < b ? -1 : 1)));

  await packAndPinBoundaryRelease(
    {
      dataset: { id: "meteoalarm-regions", version },
      regions,
      sources,
    },
    { manifestPath: values.manifest, cacheDir: values.cache },
  );

  const codes = regions.map(({ code }) => code);
  await writeFile(values["codes-out"], renderRegionCodes(codes, aliases));

  const components = regions.reduce((sum, { components }) => sum + components.length, 0);
  const holes = regions.reduce((sum, { components }) => sum + components.reduce((inner, rings) => inner + rings.length - 1, 0), 0);
  const regionsWithInvalid = new Set(findings.map(({ code }) => code)).size;
  console.log(
    `${regions.length} regions across ${REGION_CODE_COUNTRIES.size} countries, ${components} components, ${holes} holes, ${aliases.size} aliases, ${findings.length} reviewed self-intersecting components in ${regionsWithInvalid} regions`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
