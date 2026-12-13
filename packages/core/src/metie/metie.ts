import { OutOfCoverageError, SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, PlaceRef, SourceAdapter, SourceForecast } from "../types.ts";
import { METIE_ATTRIBUTION } from "./attribution.ts";
import { parseMetieForecast } from "./parse.ts";

export const METIE_FORECAST_URL = "https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast";

const TIMEOUT_MS = 10_000;
const EXPIRY_MS = 60 * 60 * 1000;

export function metieForecastUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  const url = new URL(METIE_FORECAST_URL);
  url.search = new URLSearchParams({
    lat: String(lat),
    long: String(lon),
  }).toString();
  return url.toString();
}

async function fetchMetieForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(metieForecastUrl(rounded), {
      headers: { "User-Agent": ctx.userAgent, Accept: "application/xml" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("metie", "Met Éireann isn't responding", { cause });
  }

  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("metie", `Met Éireann answered with HTTP ${status}`);
  }

  const expiresAt = new Date(fetchedAt.getTime() + EXPIRY_MS);
  try {
    return parseMetieForecast(body, rounded, { fetchedAt, expiresAt });
  } catch (cause) {
    if (cause instanceof OutOfCoverageError) throw cause;
    throw new SourceUnavailableError("metie", "Met Éireann's response couldn't be parsed", { cause });
  }
}

export const metie: SourceAdapter = {
  id: "metie",
  kind: "official",
  attribution: METIE_ATTRIBUTION,
  covers: (place: PlaceRef) => place.country.toUpperCase() === "IE",
  fetchForecast: fetchMetieForecast,
};
