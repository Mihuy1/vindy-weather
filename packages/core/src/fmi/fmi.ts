import { OutOfCoverageError, SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, PlaceRef, SourceAdapter, SourceForecast } from "../types.ts";
import { FMI_ATTRIBUTION } from "./attribution.ts";
import { FMI_PARAMETERS, parseFmiForecast } from "./parse.ts";

const ENDPOINT = "https://opendata.fmi.fi/wfs";
const STORED_QUERY = "fmi::forecast::edited::weather::scandinavia::point::multipointcoverage";

/** FMI covers places in these countries (ISO 3166-1 alpha-2). */
const COVERED_COUNTRIES = new Set(["FI", "SE", "NO", "DK", "EE", "LV", "LT"]);

/**
 * How far back the request starts: far enough to cover today's local midnight in any time zone, even on a 25-hour
 * day, so today's row in the daily forecast covers the whole day. It doesn't depend on the place's time zone, so a
 * cache can stay keyed by source and coordinates. FMI returns its forecast for past hours too.
 */
const PAST_HOURS = 25;
/**
 * How far past the start the request asks for. Without an endtime FMI returns only 72 hours; the edited forecast
 * ends about 9.4 days out, so 12 days reaches its end. The hours past it come back as NaN and are dropped.
 */
const REQUEST_SPAN_MS = 12 * 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
/**
 * The longest a forecast stays fresh. FMI sends max-age=21600 (6 hours), but it regenerates the first ~9 hours of its
 * forecast about hourly, so expiry is FMI's time capped at one hour (and one hour if FMI sends none).
 */
const MAX_AGE_CAP_S = 60 * 60;

/** The FMI request URL: from 25 hours before the current UTC hour to the end of FMI's forecast. */
export function fmiForecastUrl(coordinates: Coordinates, now: Date): string {
  const { lat, lon } = roundCoordinates(coordinates);
  const start = (Math.floor(now.getTime() / HOUR_MS) - PAST_HOURS) * HOUR_MS;
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "getFeature",
    storedquery_id: STORED_QUERY,
    latlon: `${lat},${lon}`,
    parameters: FMI_PARAMETERS.join(","),
    timestep: "60",
    starttime: new Date(start).toISOString().replace(".000Z", "Z"),
    endtime: new Date(start + REQUEST_SPAN_MS).toISOString().replace(".000Z", "Z"),
  }).toString();
  return url.toString();
}

/** FMI's out-of-coverage answer: HTTP 400 with an OWS ExceptionReport saying "No data available". */
function isOutOfCoverage(status: number, body: string): boolean {
  return status === 400 && body.includes("ExceptionReport") && body.includes("No data available");
}

function maxAgeSeconds(cacheControl: string | null): number {
  const match = cacheControl?.match(/(?:^|[,\s])max-age=(\d+)/i);
  return match ? Math.min(Number(match[1]), MAX_AGE_CAP_S) : MAX_AGE_CAP_S;
}

async function fetchFmiForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  let status: number;
  let body: string;
  let cacheControl: string | null;
  try {
    const response = await ctx.fetch(fmiForecastUrl(rounded, fetchedAt), {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    cacheControl = response.headers.get("Cache-Control");
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("fmi", "FMI isn't responding", { cause });
  }

  if (isOutOfCoverage(status, body)) throw new OutOfCoverageError("fmi");
  // Any other 400 means the request itself is wrong: a bug here, not an FMI outage.
  if (status === 400) throw new Error(`FMI rejected the request: ${body.slice(0, 500)}`);
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("fmi", `FMI answered with HTTP ${status}`);
  }

  const expiresAt = new Date(fetchedAt.getTime() + maxAgeSeconds(cacheControl) * 1000);
  try {
    return parseFmiForecast(body, rounded, { fetchedAt, expiresAt });
  } catch (cause) {
    throw new SourceUnavailableError("fmi", "FMI's response couldn't be parsed", { cause });
  }
}

/** FMI, Finland's national source: the meteorologist-edited Scandinavian point forecast. */
export const fmi: SourceAdapter = {
  id: "fmi",
  kind: "official",
  attribution: FMI_ATTRIBUTION,
  covers: (place: PlaceRef) => COVERED_COUNTRIES.has(place.country.toUpperCase()),
  fetchForecast: fetchFmiForecast,
};
