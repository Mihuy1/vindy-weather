import type { SourceId } from "@vindy/core";

export const SOURCE_COUNTRY: Readonly<Record<SourceId, string | null>> = {
  fmi: "FI",
  smhi: "SE",
  metno: "NO",
  nws: "US",
  openmeteo: null,
};
