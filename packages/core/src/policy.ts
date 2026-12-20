import { BRIGHT_SKY_WRAPPER } from "./dwd/attribution.ts";
import { METEOALARM_COUNTRIES, meteoalarmWarningsSource } from "./meteoalarm/countries.ts";
import type { RadarSourceId, SourceId, WarningsAdapter, WarningsSource } from "./types.ts";

type NationalSourceId = Exclude<SourceId, "openmeteo">;

const NATIONAL_SOURCES: Readonly<Record<string, NationalSourceId>> = {
  FI: "fmi",
  SE: "smhi",
  NO: "metno",
  US: "nws",
  PR: "nws",
  VI: "nws",
  GU: "nws",
  AS: "nws",
  MP: "nws",
  DE: "dwd",
  IE: "metie",
};

const NATIONAL_WARNINGS_SOURCES: Readonly<Record<NationalSourceId, WarningsSource>> = {
  fmi: { id: "fmi", name: "FMI", country: "FI" },
  smhi: { id: "smhi", name: "SMHI", country: "SE" },
  metno: { id: "metno", name: "MET Norway", country: "NO" },
  nws: { id: "nws", name: "NWS", country: "US" },
  dwd: { id: "dwd", name: "DWD", country: "DE", wrapper: BRIGHT_SKY_WRAPPER },
  metie: { id: "metie", name: "Met Éireann", country: "IE" },
};

export const NATIONAL_WARNINGS_KINDS = {
  fmi: "feed",
  smhi: "feed",
  metno: "point",
  nws: "point",
  dwd: "point",
  metie: "feed",
} as const satisfies Readonly<Record<NationalSourceId, WarningsAdapter["kind"]>>;

const COUNTRY_WARNINGS_SOURCES: Readonly<Record<string, WarningsSource>> = {
  ...Object.fromEntries(METEOALARM_COUNTRIES.map((entry) => [entry.country, meteoalarmWarningsSource(entry)])),
};

export function nationalSource(country: string): SourceId | undefined {
  const upper = country.toUpperCase();
  return Object.hasOwn(NATIONAL_SOURCES, upper) ? NATIONAL_SOURCES[upper] : undefined;
}

export function hasNationalSource(country: string): boolean {
  return nationalSource(country) !== undefined;
}

export function defaultSource(country: string): SourceId {
  return nationalSource(country) ?? "openmeteo";
}

export function warningsSource(country: string): WarningsSource | undefined {
  const upper = country.toUpperCase();
  if (Object.hasOwn(COUNTRY_WARNINGS_SOURCES, upper)) return COUNTRY_WARNINGS_SOURCES[upper];
  if (Object.hasOwn(NATIONAL_SOURCES, upper)) return NATIONAL_WARNINGS_SOURCES[NATIONAL_SOURCES[upper]!];
  return undefined;
}

export function warningsKind(country: string): WarningsAdapter["kind"] | undefined {
  const upper = country.toUpperCase();
  if (Object.hasOwn(COUNTRY_WARNINGS_SOURCES, upper)) return "feed";
  if (Object.hasOwn(NATIONAL_SOURCES, upper)) return NATIONAL_WARNINGS_KINDS[NATIONAL_SOURCES[upper]!];
  return undefined;
}

export function radarSource(country: string): RadarSourceId {
  return country.toUpperCase() === "FI" ? "fmi" : "librewxr";
}
