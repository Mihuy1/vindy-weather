import { SourceUnavailableError } from "../errors.ts";
import type { Attribution, FetchContext, PlaceSearchResult, UiLanguage } from "../types.ts";
import { OPEN_METEO_GEOCODING_ATTRIBUTION } from "./attribution.ts";
import { parseOpenMeteoGeocoding, parseOpenMeteoPlace } from "./geocoding-parse.ts";

const ENDPOINT = "https://geocoding-api.open-meteo.com/v1/search";
const GET_ENDPOINT = "https://geocoding-api.open-meteo.com/v1/get";
const RESULT_COUNT = 10;
const OPEN_METEO_LANGUAGE: Record<UiLanguage, string> = {
  en: "en",
  fi: "fi",
  sv: "sv",
  nb: "no",
};
const FORMAT = "json";
const TIMEOUT_MS = 10_000;
const MAX_AGE_CAP_S = 24 * 60 * 60;

export interface PlaceSearchFetchResult {
  results: PlaceSearchResult[];
  attribution: Attribution;
  expiresAt: string;
}

export interface PlaceLookupFetchResult {
  place: PlaceSearchResult | null;
  attribution: Attribution;
  expiresAt: string;
}

export function openMeteoGeocodingUrl(query: string, language: UiLanguage = "en"): string {
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    name: query,
    count: String(RESULT_COUNT),
    language: OPEN_METEO_LANGUAGE[language],
    format: FORMAT,
  }).toString();
  return url.toString();
}

export function openMeteoPlaceUrl(id: string, language: UiLanguage = "en"): string {
  const url = new URL(GET_ENDPOINT);
  url.search = new URLSearchParams({
    id,
    language: OPEN_METEO_LANGUAGE[language],
  }).toString();
  return url.toString();
}

function maxAgeSeconds(cacheControl: string | null): number {
  const match = cacheControl?.match(/(?:^|[,\s])max-age=(\d+)(?:$|[,\s])/i);
  if (!match) return MAX_AGE_CAP_S;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) ? Math.min(seconds, MAX_AGE_CAP_S) : MAX_AGE_CAP_S;
}

export async function searchOpenMeteoPlaces(
  query: string,
  ctx: FetchContext,
  language: UiLanguage = "en",
): Promise<PlaceSearchFetchResult> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  let cacheControl: string | null;
  try {
    const response = await ctx.fetch(openMeteoGeocodingUrl(query, language), {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    cacheControl = response.headers.get("Cache-Control");
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("openmeteo", "Open-Meteo isn't responding", { cause });
  }

  if (status === 400) throw new Error(`Open-Meteo rejected the geocoding request: ${body.slice(0, 500)}`);
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("openmeteo", `Open-Meteo answered with HTTP ${status}`);
  }

  const expiresAt = new Date(fetchedAt.getTime() + maxAgeSeconds(cacheControl) * 1000).toISOString();
  try {
    const results = parseOpenMeteoGeocoding(body);
    return { results, attribution: OPEN_METEO_GEOCODING_ATTRIBUTION, expiresAt };
  } catch (cause) {
    throw new SourceUnavailableError("openmeteo", "Open-Meteo's geocoding response couldn't be parsed", { cause });
  }
}

function isLocationNotFound(body: string): boolean {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return false;
    const record = parsed as { error?: unknown; reason?: unknown };
    return (
      record.error === true &&
      typeof record.reason === "string" &&
      record.reason.toLowerCase().includes("location id not found")
    );
  } catch {
    return false;
  }
}

export async function fetchOpenMeteoPlace(
  id: string,
  ctx: FetchContext,
  language: UiLanguage = "en",
): Promise<PlaceLookupFetchResult> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  let cacheControl: string | null;
  try {
    const response = await ctx.fetch(openMeteoPlaceUrl(id, language), {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    cacheControl = response.headers.get("Cache-Control");
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("openmeteo", "Open-Meteo isn't responding", { cause });
  }

  const expiresAt = new Date(fetchedAt.getTime() + maxAgeSeconds(cacheControl) * 1000).toISOString();
  if (status === 400) {
    if (isLocationNotFound(body)) {
      return { place: null, attribution: OPEN_METEO_GEOCODING_ATTRIBUTION, expiresAt };
    }
    throw new Error(`Open-Meteo rejected the geocoding request: ${body.slice(0, 500)}`);
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("openmeteo", `Open-Meteo answered with HTTP ${status}`);
  }

  try {
    const place = parseOpenMeteoPlace(body);
    return { place, attribution: OPEN_METEO_GEOCODING_ATTRIBUTION, expiresAt };
  } catch (cause) {
    throw new SourceUnavailableError("openmeteo", "Open-Meteo's geocoding response couldn't be parsed", { cause });
  }
}
