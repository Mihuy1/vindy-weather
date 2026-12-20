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

export function resolveMeteoalarmRegionCode(
  geocodes: readonly MeteoalarmGeocode[],
  mappings: MeteoalarmRegionMappings = DEFAULT_METEOALARM_MAPPINGS,
): string | undefined {
  for (const geocode of geocodes) {
    if (geocode.name === "EMMA_ID" && mappings.codes.has(geocode.value)) return geocode.value;
  }
  for (const geocode of geocodes) {
    if (geocode.name === "EMMA_ID") continue;
    const code = mappings.aliases.get(`${geocode.name}:${geocode.value}`);
    if (code !== undefined && mappings.codes.has(code)) return code;
  }
  return undefined;
}

export function meteoalarmMappingsVersion({ codes, aliases }: MeteoalarmRegionMappings): string {
  const parts = [
    ...[...codes].sort(),
    "",
    ...[...aliases.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, code]) => `${key}=${code}`),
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
