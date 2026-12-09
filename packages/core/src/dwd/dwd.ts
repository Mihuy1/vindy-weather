import { OutOfCoverageError, SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, FetchContext, PlaceRef, SourceAdapter, SourceForecast } from "../types.ts";
import { BRIGHT_SKY_WRAPPER, DWD_ATTRIBUTION } from "./attribution.ts";
import { parseBrightSkyForecast, parseBrightSkySources } from "./parse.ts";

const API = "https://api.brightsky.dev";
const TIMEOUT_MS = 10_000;
const HOUR_MS = 60 * 60 * 1000;
const EXPIRY_MS = HOUR_MS;
const LOOKUP_CACHE_MS = 24 * HOUR_MS;
const FORECAST_HOURS = 264;

export function brightSkySourcesUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  return `${API}/sources?lat=${lat}&lon=${lon}`;
}

function isoHour(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 13)}:00:00Z`;
}

export function brightSkyWeatherUrl(sourceId: number, now: Date): string {
  const hour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const date = isoHour(hour);
  const lastDate = isoHour(hour + FORECAST_HOURS * HOUR_MS);
  return `${API}/weather?source_id=${sourceId}&date=${date}&last_date=${lastDate}&units=si`;
}

function lookupCacheKey(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  return `dwd:source:${lat.toFixed(4)},${lon.toFixed(4)}`;
}

async function get(url: string, ctx: FetchContext): Promise<{ status: number; body: string }> {
  try {
    const response = await ctx.fetch(url, {
      headers: { "User-Agent": ctx.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: response.status, body: await response.text() };
  } catch (cause) {
    throw new SourceUnavailableError("dwd", "Bright Sky isn't responding", { cause });
  }
}

// Bright Sky's answer when no source lies within reach: 404 {"detail":"No sources match your criteria"}.
function isNoSourceNearby(status: number, body: string): boolean {
  if (status !== 404) return false;
  try {
    const detail = (JSON.parse(body) as { detail?: unknown }).detail;
    return typeof detail === "string" && detail.includes("No sources match");
  } catch {
    return false;
  }
}

async function forecastSourceId(coordinates: Coordinates, ctx: FetchContext, fetchedAt: Date): Promise<number> {
  const key = lookupCacheKey(coordinates);
  const cached = await ctx.lookupCache?.get(key);
  if (cached !== undefined && /^\d+$/.test(cached)) return Number(cached);

  const { status, body } = await get(brightSkySourcesUrl(coordinates), ctx);
  if (isNoSourceNearby(status, body)) throw new OutOfCoverageError("dwd");
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("dwd", `Bright Sky answered with HTTP ${status}`);
  }
  let id: number | undefined;
  try {
    id = parseBrightSkySources(body, fetchedAt);
  } catch (cause) {
    throw new SourceUnavailableError("dwd", "Bright Sky's sources response couldn't be parsed", { cause });
  }
  if (id === undefined) throw new OutOfCoverageError("dwd");

  await ctx.lookupCache?.put(key, String(id), new Date(fetchedAt.getTime() + LOOKUP_CACHE_MS));
  return id;
}

async function fetchDwdForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast> {
  const fetchedAt = ctx.now();
  const rounded = roundCoordinates(coordinates);
  const sourceId = await forecastSourceId(rounded, ctx, fetchedAt);

  const { status, body } = await get(brightSkyWeatherUrl(sourceId, fetchedAt), ctx);
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("dwd", `Bright Sky answered with HTTP ${status}`);
  }
  try {
    return parseBrightSkyForecast(body, rounded, {
      fetchedAt,
      expiresAt: new Date(fetchedAt.getTime() + EXPIRY_MS),
    });
  } catch (cause) {
    throw new SourceUnavailableError("dwd", "Bright Sky's weather response couldn't be parsed", { cause });
  }
}

export const dwd: SourceAdapter = {
  id: "dwd",
  kind: "official",
  attribution: DWD_ATTRIBUTION,
  wrapper: BRIGHT_SKY_WRAPPER,
  covers: (place: PlaceRef) => place.country.toUpperCase() === "DE",
  fetchForecast: fetchDwdForecast,
};
