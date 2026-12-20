import { SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import { NATIONAL_WARNINGS_KINDS } from "../policy.ts";
import type { Coordinates, FetchContext, PointWarningsAdapter, SourceWarnings } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import { parseNwsWarnings } from "./warnings-parse.ts";

const ENDPOINT = "https://api.weather.gov/alerts/active";
const TIMEOUT_MS = 10_000;

export function nwsWarningsUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({ point: `${lat},${lon}` }).toString();
  return url.toString();
}

async function fetchNwsWarnings(coordinates: Coordinates, ctx: FetchContext): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  let status: number;
  let expires: string | null;
  let body: string;
  try {
    const response = await ctx.fetch(nwsWarningsUrl(coordinates), {
      headers: { "User-Agent": ctx.userAgent, Accept: "application/geo+json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    expires = response.headers.get("Expires");
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("nws", "NWS isn't responding", { cause });
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("nws", `NWS answered with HTTP ${status}`);
  }

  let warnings;
  try {
    warnings = parseNwsWarnings(body);
  } catch (cause) {
    throw new SourceUnavailableError("nws", "NWS's warnings couldn't be parsed", { cause });
  }
  const upstreamExpiresAt = expires === null ? undefined : new Date(expires);
  return {
    source: "nws",
    warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt, upstreamExpiresAt).toISOString(),
  };
}

export const nwsWarnings: PointWarningsAdapter = {
  id: "nws",
  kind: NATIONAL_WARNINGS_KINDS.nws,
  fetchWarnings: fetchNwsWarnings,
};
