import { roundCoordinates } from "../etiquette.ts";
import type { PlaceSearchResult } from "../types.ts";

const COUNTRY_CODE_RE = /^[A-Za-z]{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function readOptionalText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseEntry(entry: unknown): PlaceSearchResult | undefined {
  if (!isRecord(entry)) return undefined;

  const { id, name, latitude, longitude, country_code: countryCode, timezone, admin1, country } = entry;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return undefined;
  if (typeof name !== "string") return undefined;
  const trimmedName = name.trim();
  if (trimmedName.length === 0) return undefined;
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) return undefined;
  if (typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return undefined;
  }
  if (typeof countryCode !== "string" || !COUNTRY_CODE_RE.test(countryCode)) return undefined;
  if (!isValidTimeZone(timezone)) return undefined;

  const result: PlaceSearchResult = {
    id: String(id),
    name: trimmedName,
    country: countryCode.toUpperCase(),
    coordinates: roundCoordinates({ lat: latitude, lon: longitude }),
    timeZone: timezone,
  };

  const region = readOptionalText(admin1);
  if (region !== undefined) result.region = region;

  const countryName = readOptionalText(country);
  if (countryName !== undefined) result.countryName = countryName;

  return result;
}

export function parseOpenMeteoGeocoding(json: string): PlaceSearchResult[] {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) {
    throw new Error("Open-Meteo geocoding response is not an object");
  }
  if (parsed.results === undefined) {
    return [];
  }
  if (!Array.isArray(parsed.results)) {
    throw new Error("Open-Meteo geocoding response has invalid results field");
  }

  const results: PlaceSearchResult[] = [];
  for (const entry of parsed.results) {
    const place = parseEntry(entry);
    if (place !== undefined) results.push(place);
  }
  return results;
}

export function parseOpenMeteoPlace(json: string): PlaceSearchResult {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) {
    throw new Error("Open-Meteo geocoding response is not an object");
  }
  const place = parseEntry(parsed);
  if (place === undefined) {
    throw new Error("Open-Meteo geocoding response is missing required place fields");
  }
  return place;
}
