import { generateBoundaryFiles, type RegionBoundary } from "../../scripts/boundary-files.ts";
import { metieWarnings } from "../../src/metie/warnings.ts";
import samples from "./county-samples.json" with { type: "json" };

export const countySamples = samples as RegionBoundary[];
const files = generateBoundaryFiles({ dataset: metieWarnings.boundaries!, regions: countySamples });

export async function readCountySample(path: string) {
  const bytes = files.get(path);
  if (!bytes) throw new Error(`Missing county fixture: ${path}`);
  return bytes;
}
