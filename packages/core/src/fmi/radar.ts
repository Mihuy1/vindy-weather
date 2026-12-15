import { SourceUnavailableError } from "../errors.ts";
import { RADAR_MAX_AGE } from "../radar.ts";
import type { FetchContext, RadarAdapter, SourceRadar } from "../types.ts";
import { FMI_ATTRIBUTION } from "./attribution.ts";
import { FMI_RADAR_LAYER, FMI_RADAR_TILE_SIZE, parseFmiRadar } from "./radar-parse.ts";

export const FMI_RADAR_URL = `https://openwms.fmi.fi/geoserver/Radar/${FMI_RADAR_LAYER}/wms?service=WMS&version=1.3.0&request=GetCapabilities`;

const TIMEOUT_MS = 10_000;

async function fetchFmiRadar(ctx: FetchContext): Promise<SourceRadar> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(FMI_RADAR_URL, {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("fmi", "FMI isn't responding", { cause });
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("fmi", `FMI answered with HTTP ${status}`);
  }
  const expiresAt = new Date(fetchedAt.getTime() + RADAR_MAX_AGE);
  try {
    return parseFmiRadar(body, { fetchedAt, expiresAt });
  } catch (cause) {
    throw new SourceUnavailableError("fmi", "FMI's response couldn't be parsed", { cause });
  }
}

export const fmiRadar: RadarAdapter = {
  id: "fmi",
  attribution: FMI_ATTRIBUTION,
  tileSize: FMI_RADAR_TILE_SIZE,
  fetchRadar: fetchFmiRadar,
};
