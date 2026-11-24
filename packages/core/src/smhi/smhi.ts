import { OutOfCoverageError, SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, PlaceRef, SourceAdapter, SourceForecast } from "../types.ts";
import { SMHI_ATTRIBUTION } from "./attribution.ts";
import { parseSmhiForecast } from "./parse.ts";

const ENDPOINT = "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point";

const COVERED_COUNTRIES = new Set(["FI", "SE", "NO", "DK", "EE", "LV", "LT"]);

const TIMEOUT_MS = 10_000;
const MAX_AGE_CAP_S = 60 * 60;

export function smhiForecastUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  return `${ENDPOINT}/lon/${lon}/lat/${lat}/data.json`;
}

function isOutOfCoverage(status: number, body: string): boolean {
  return status === 404 && body.toLowerCase().includes("out of bounds");
}

function maxAgeSeconds(cacheControl: string | null): number {
  const match = cacheControl?.match(/(?:^|[,\s])max-age=(\d+)/i);
  return match ? Math.min(Number(match[1]), MAX_AGE_CAP_S) : MAX_AGE_CAP_S;
}

async function fetchSmhiForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  let status: number;
  let body: string;
  let cacheControl: string | null;
  try {
    const response = await ctx.fetch(smhiForecastUrl(rounded), {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    cacheControl = response.headers.get("Cache-Control");
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("smhi", "SMHI isn't responding", { cause });
  }

  if (isOutOfCoverage(status, body)) throw new OutOfCoverageError("smhi");
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("smhi", `SMHI answered with HTTP ${status}`);
  }

  const expiresAt = new Date(fetchedAt.getTime() + maxAgeSeconds(cacheControl) * 1000);
  try {
    return parseSmhiForecast(body, rounded, { fetchedAt, expiresAt });
  } catch (cause) {
    throw new SourceUnavailableError("smhi", "SMHI's response couldn't be parsed", { cause });
  }
}

export const smhi: SourceAdapter = {
  id: "smhi",
  kind: "official",
  attribution: SMHI_ATTRIBUTION,
  covers: (place: PlaceRef) => COVERED_COUNTRIES.has(place.country.toUpperCase()),
  fetchForecast: fetchSmhiForecast,
};
