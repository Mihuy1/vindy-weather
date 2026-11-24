import { SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, PlaceRef, SourceAdapter, SourceForecast } from "../types.ts";
import { OPEN_METEO_ATTRIBUTION } from "./attribution.ts";
import { OPEN_METEO_PARAMETERS, parseOpenMeteoForecast } from "./parse.ts";

const ENDPOINT = "https://api.open-meteo.com/v1/forecast";

const NATIONAL_SOURCE_COUNTRIES = new Set([
  "FI",
  "SE",
  "NO",
  "DK",
  "EE",
  "LV",
  "LT",
  "US",
  "PR",
  "VI",
  "GU",
  "AS",
  "MP",
]);

const PAST_HOURS = 25;
const FORECAST_HOURS = 264;
const HOUR_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

export function openMeteoForecastUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: OPEN_METEO_PARAMETERS.join(","),
    wind_speed_unit: "ms",
    timeformat: "unixtime",
    past_hours: String(PAST_HOURS),
    forecast_hours: String(FORECAST_HOURS),
  }).toString();
  return url.toString();
}

async function fetchOpenMeteoForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(openMeteoForecastUrl(rounded), {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("openmeteo", "Open-Meteo isn't responding", { cause });
  }

  if (status === 400) throw new Error(`Open-Meteo rejected the request: ${body.slice(0, 500)}`);
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("openmeteo", `Open-Meteo answered with HTTP ${status}`);
  }

  const expiresAt = new Date(fetchedAt.getTime() + HOUR_MS);
  try {
    return parseOpenMeteoForecast(body, rounded, { fetchedAt, expiresAt });
  } catch (cause) {
    throw new SourceUnavailableError("openmeteo", "Open-Meteo's response couldn't be parsed", { cause });
  }
}

export const openmeteo: SourceAdapter = {
  id: "openmeteo",
  kind: "aggregator",
  attribution: OPEN_METEO_ATTRIBUTION,
  covers: (place: PlaceRef) => !NATIONAL_SOURCE_COUNTRIES.has(place.country.toUpperCase()),
  fetchForecast: fetchOpenMeteoForecast,
};
