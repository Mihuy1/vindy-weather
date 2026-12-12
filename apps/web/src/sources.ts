import { BRIGHT_SKY_WRAPPER, type SourceId, type Wrapper } from "@vindy/core";

export const SOURCE_COUNTRY: Readonly<Record<SourceId, string | null>> = {
  fmi: "FI",
  smhi: "SE",
  metno: "NO",
  nws: "US",
  dwd: "DE",
  openmeteo: null,
};

export const SOURCE_WRAPPER: Readonly<Record<SourceId, Wrapper | null>> = {
  fmi: null,
  smhi: null,
  metno: null,
  nws: null,
  dwd: BRIGHT_SKY_WRAPPER,
  openmeteo: null,
};
