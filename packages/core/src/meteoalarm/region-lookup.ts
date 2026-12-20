import { crc32 } from "../boundaries/format.ts";
import { METEOALARM_ALIASES, METEOALARM_REGION_CODES } from "./region-codes.ts";
import { isSea } from "./sea.ts";
import type { MeteoalarmGeocode } from "./warnings-parse.ts";

export interface MeteoalarmRegionMappings {
  codes: ReadonlySet<string>;
  aliases: ReadonlyMap<string, string>;
}

export const DEFAULT_METEOALARM_MAPPINGS: MeteoalarmRegionMappings = {
  codes: METEOALARM_REGION_CODES,
  aliases: METEOALARM_ALIASES,
};

function geocodeTarget({ name, value }: MeteoalarmGeocode, aliases?: ReadonlyMap<string, string>): string | undefined {
  return name === "EMMA_ID" ? value : aliases?.get(`${name}:${value}`);
}

export function hasSeaGeocode(
  geocodes: readonly MeteoalarmGeocode[],
  aliases?: ReadonlyMap<string, string>,
): boolean {
  return geocodes.some((geocode) => {
    const code = geocodeTarget(geocode, aliases);
    return code !== undefined && isSea(code);
  });
}

export function resolveMeteoalarmRegionCodes(
  geocodes: readonly MeteoalarmGeocode[],
  { codes, aliases }: MeteoalarmRegionMappings,
): string[] {
  const explicit = geocodes.filter(({ name, value }) => name === "EMMA_ID" && codes.has(value)).map(({ value }) => value);
  if (explicit.length > 0) return explicit;
  return geocodes.flatMap((geocode) => {
    const code = geocode.name === "EMMA_ID" ? undefined : geocodeTarget(geocode, aliases);
    return code !== undefined && codes.has(code) ? [code] : [];
  });
}

export function meteoalarmMappingsVersion({ codes, aliases }: MeteoalarmRegionMappings): string {
  const parts = [
    ...[...codes].sort(),
    "",
    ...[...aliases.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, code]) => `${key}=${code}`),
  ];
  const text = parts.join("\n");
  const bytes = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    bytes[i * 2] = unit & 0xff;
    bytes[i * 2 + 1] = unit >>> 8;
  }
  return crc32(bytes).toString(16).padStart(8, "0");
}
