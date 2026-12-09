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
  DE: "dwd",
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
