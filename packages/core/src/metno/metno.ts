import { SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, SourceAdapter, SourceForecast } from "../types.ts";
import { METNO_ATTRIBUTION } from "./attribution.ts";
import { parseMetnoForecast } from "./parse.ts";

const ENDPOINT = "https://api.met.no/weatherapi/locationforecast/2.0/complete";
const TIMEOUT_MS = 10_000;
const MAX_EXPIRY_MS = 60 * 60 * 1000;

export function metnoForecastUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
  }).toString();
  return url.toString();
}

function expiryFromHeaders(fetchedAt: Date, expiresHeader: string | null): Date {
  const maxExpiry = fetchedAt.getTime() + MAX_EXPIRY_MS;
  if (expiresHeader) {
    const parsed = Date.parse(expiresHeader);
    if (!Number.isNaN(parsed)) {
      return new Date(Math.min(parsed, maxExpiry));
    }
  }
  return new Date(maxExpiry);
}

async function fetchMetnoForecast(
  coordinates: Coordinates,
  ctx: FetchContext,
  previous?: SourceForecast,
): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  const headers: Record<string, string> = { "User-Agent": ctx.userAgent };
  if (previous?.lastModified) {
    headers["If-Modified-Since"] = previous.lastModified;
  }

  let status: number;
  let expiresHeader: string | null;
  let lastModifiedHeader: string | null;
  let body: string;
  try {
    const response = await ctx.fetch(metnoForecastUrl(rounded), {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    expiresHeader = response.headers.get("Expires");
    lastModifiedHeader = response.headers.get("Last-Modified");
    body = status === 304 ? "" : await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("metno", "MET Norway isn't responding", { cause });
  }

  const expiresAt = expiryFromHeaders(fetchedAt, expiresHeader);

  if (status === 304) {
    if (!previous) {
      throw new SourceUnavailableError("metno", "MET Norway answered with HTTP 304 without a cached forecast");
    }
    const lastModified = lastModifiedHeader ?? previous.lastModified;
    const refreshed: SourceForecast = {
      ...previous,
      fetchedAt: fetchedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    if (lastModified !== undefined) {
      refreshed.lastModified = lastModified;
    }
    return refreshed;
  }

  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("metno", `MET Norway answered with HTTP ${status}`);
  }

  try {
    const times =
      lastModifiedHeader !== null
        ? { fetchedAt, expiresAt, lastModified: lastModifiedHeader }
        : { fetchedAt, expiresAt };
    return parseMetnoForecast(body, rounded, times);
  } catch (cause) {
    throw new SourceUnavailableError("metno", "MET Norway's response couldn't be parsed", { cause });
  }
}

export const metno: SourceAdapter = {
  id: "metno",
  kind: "official",
  attribution: METNO_ATTRIBUTION,
  covers: () => true,
  fetchForecast: fetchMetnoForecast,
};
