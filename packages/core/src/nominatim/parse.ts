import type { ReverseGeocodeResult } from "../types.ts";

const COUNTRY_CODE_RE = /^[A-Za-z]{2}$/;
const LOCAL_NAME_FIELDS = ["neighbourhood", "quarter", "suburb"] as const;
const SETTLEMENT_FIELDS = ["city", "town", "village", "hamlet", "municipality"] as const;
const REGION_FIELDS = ["state", "county"] as const;
const ADMINISTRATIVE_FALLBACK_FIELDS = ["county", "state"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOptionalText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function pickFirstText(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const text = readOptionalText(record[key]);
    if (text !== undefined) return text;
  }
  return undefined;
}

export function parseNominatimReverse(json: string): ReverseGeocodeResult | null {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) {
    throw new Error("Nominatim reverse response is not an object");
  }
  if (parsed.error !== undefined) {
    if (parsed.error === "Unable to geocode") return null;
    throw new Error(`Nominatim reverse response contained error: ${String(parsed.error)}`);
  }

  const address = parsed.address;
  if (!isRecord(address)) return null;

  const countryCode = address.country_code;
  if (typeof countryCode !== "string" || !COUNTRY_CODE_RE.test(countryCode)) return null;

  const localName = pickFirstText(address, LOCAL_NAME_FIELDS);
  const settlement = pickFirstText(address, SETTLEMENT_FIELDS);
  let name: string | undefined;
  if (localName !== undefined && settlement !== undefined) {
    name = localName.toLowerCase() === settlement.toLowerCase() ? settlement : `${localName}, ${settlement}`;
  } else {
    name = localName ?? settlement ?? pickFirstText(address, ADMINISTRATIVE_FALLBACK_FIELDS);
  }
  if (name === undefined) return null;

  const result: ReverseGeocodeResult = {
    name,
    country: countryCode.toUpperCase(),
  };

  const region = pickFirstText(address, REGION_FIELDS);
  if (region !== undefined && region.toLowerCase() !== name.toLowerCase()) result.region = region;

  return result;
}
