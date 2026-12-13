import { dwd } from "./dwd/dwd.ts";
import { fmi } from "./fmi/fmi.ts";
import { metie } from "./metie/metie.ts";
import { metno } from "./metno/metno.ts";
import { nws } from "./nws/nws.ts";
import { openmeteo } from "./openmeteo/openmeteo.ts";
import { defaultSource, hasNationalSource } from "./policy.ts";
import { smhi } from "./smhi/smhi.ts";
import type { PlaceRef, SourceAdapter, SourceId } from "./types.ts";

export { defaultSource, hasNationalSource };

export const ALL_SOURCES: readonly SourceAdapter[] = [fmi, smhi, metno, nws, dwd, metie, openmeteo];

export const SOURCE_NAMES: Readonly<Record<SourceId, string>> = {
  fmi: "FMI",
  smhi: "SMHI",
  metno: "MET Norway",
  nws: "NWS",
  dwd: "DWD",
  metie: "Met Éireann",
  openmeteo: "Open-Meteo",
};

export function coveringSources(
  place: PlaceRef,
  adapters: readonly SourceAdapter[] = ALL_SOURCES,
): SourceAdapter[] {
  return adapters.filter((adapter) => adapter.covers(place));
}
