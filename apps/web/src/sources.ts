import { BRIGHT_SKY_WRAPPER, SOURCE_NAMES, type SourceId, type WarningsSource, type Wrapper } from "@vindy/core";
import type { TFunction } from "i18next";

export function warningsSourceName(source: WarningsSource, t: TFunction): string {
  return Object.hasOwn(SOURCE_NAMES, source.id) ? t(`source.names.${source.id as SourceId}`) : source.name;
}

export const SOURCE_COUNTRY: Readonly<Record<SourceId, string | null>> = {
  fmi: "FI",
  smhi: "SE",
  metno: "NO",
  nws: "US",
  dwd: "DE",
  metie: "IE",
  openmeteo: null,
};

export const SOURCE_WRAPPER: Readonly<Record<SourceId, Wrapper | null>> = {
  fmi: null,
  smhi: null,
  metno: null,
  nws: null,
  dwd: BRIGHT_SKY_WRAPPER,
  metie: null,
  openmeteo: null,
};
