import { generateBoundaryFiles, type RegionBoundary } from "../../scripts/boundary-files.ts";
import { METEOALARM_REGIONS_DATASET } from "../../src/meteoalarm/warnings.ts";
import samples from "./meteoalarm-samples.json" with { type: "json" };

export const meteoalarmSamples = samples as RegionBoundary[];
const files = generateBoundaryFiles({ dataset: METEOALARM_REGIONS_DATASET, regions: meteoalarmSamples });

export async function readMeteoalarmSample(path: string): Promise<Uint8Array> {
  const bytes = files.get(path);
  if (!bytes) throw new Error(`Missing MeteoAlarm fixture: ${path}`);
  return bytes;
}
