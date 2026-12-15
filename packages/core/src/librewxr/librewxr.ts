import { SourceUnavailableError } from "../errors.ts";
import { RADAR_MAX_AGE } from "../radar.ts";
import type { FetchContext, RadarAdapter, SourceRadar } from "../types.ts";
import { LIBREWXR_ATTRIBUTION } from "./attribution.ts";
import { LIBREWXR_TILE_SIZE, parseLibreWxrRadar } from "./parse.ts";

export const LIBREWXR_RADAR_URL = "https://api.librewxr.net/public/weather-maps.json";

const TIMEOUT_MS = 10_000;

async function fetchLibreWxrRadar(ctx: FetchContext): Promise<SourceRadar> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(LIBREWXR_RADAR_URL, {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("librewxr", "LibreWXR isn't responding", { cause });
  }

  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("librewxr", `LibreWXR answered with HTTP ${status}`);
  }

  const expiresAt = new Date(fetchedAt.getTime() + RADAR_MAX_AGE);
  try {
    return parseLibreWxrRadar(body, { fetchedAt, expiresAt });
  } catch (cause) {
    throw new SourceUnavailableError("librewxr", "LibreWXR's response couldn't be parsed", { cause });
  }
}

export const librewxr: RadarAdapter = {
  id: "librewxr",
  attribution: LIBREWXR_ATTRIBUTION,
  tileSize: LIBREWXR_TILE_SIZE,
  fetchRadar: fetchLibreWxrRadar,
};
