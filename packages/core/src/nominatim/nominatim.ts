import { NominatimUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, ReverseGeocodeResponse, UiLanguage } from "../types.ts";
import { NOMINATIM_ATTRIBUTION } from "./attribution.ts";
import { parseNominatimReverse } from "./parse.ts";

export const DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org";
const FORMAT = "jsonv2";
const ZOOM = "10";
const LAYER = "address";
const NOMINATIM_ACCEPT_LANGUAGE: Record<UiLanguage, string> = {
  en: "en",
  fi: "fi,en",
  sv: "sv,en",
  nb: "nb,no,en",
};
const TIMEOUT_MS = 10_000;

export function nominatimReverseUrl(baseUrl: string, coordinates: Coordinates, language: UiLanguage = "en"): string {
  const rounded = roundCoordinates(coordinates, 2);
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL("reverse", normalizedBase);
  url.search = new URLSearchParams({
    lat: String(rounded.lat),
    lon: String(rounded.lon),
    format: FORMAT,
    zoom: ZOOM,
    layer: LAYER,
    "accept-language": NOMINATIM_ACCEPT_LANGUAGE[language],
  }).toString();
  return url.toString();
}

export async function reverseGeocodeNominatim(
  baseUrl: string,
  coordinates: Coordinates,
  ctx: FetchContext,
  language: UiLanguage = "en",
): Promise<ReverseGeocodeResponse | null> {
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(nominatimReverseUrl(baseUrl, coordinates, language), {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new NominatimUnavailableError("Nominatim isn't responding", { cause });
  }

  if (status === 400) throw new Error(`Nominatim rejected the reverse request: ${body.slice(0, 500)}`);
  if (status < 200 || status >= 300) {
    throw new NominatimUnavailableError(`Nominatim answered with HTTP ${status}`);
  }

  try {
    const place = parseNominatimReverse(body);
    if (place === null) return null;
    return { ...place, attribution: NOMINATIM_ATTRIBUTION };
  } catch (cause) {
    throw new NominatimUnavailableError("Nominatim's response couldn't be parsed", { cause });
  }
}
