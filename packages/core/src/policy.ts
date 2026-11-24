import type { SourceId } from "./types.ts";

const NATIONAL_SOURCES: Readonly<Record<string, SourceId>> = {
  FI: "fmi",
  SE: "smhi",
  NO: "metno",
  US: "nws",
  PR: "nws",
  VI: "nws",
  GU: "nws",
  AS: "nws",
  MP: "nws",
};

export function hasNationalSource(country: string): boolean {
  return Object.hasOwn(NATIONAL_SOURCES, country.toUpperCase());
}

export function defaultSource(country: string): SourceId {
  return NATIONAL_SOURCES[country.toUpperCase()] ?? "openmeteo";
}
