import { SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import { NATIONAL_WARNINGS_KINDS } from "../policy.ts";
import type { Coordinates, FetchContext, PointWarningsAdapter, SourceWarning, SourceWarnings } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import { parseBrightSkyAlerts } from "./warnings-parse.ts";

const ENDPOINT = "https://api.brightsky.dev/alerts";
const TIMEOUT_MS = 10_000;

export function brightSkyAlertsUrl(coordinates: Coordinates): string {
  const { lat, lon } = roundCoordinates(coordinates);
  return `${ENDPOINT}?lat=${lat}&lon=${lon}`;
}

async function fetchDwdWarnings(coordinates: Coordinates, ctx: FetchContext): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(brightSkyAlertsUrl(coordinates), {
      headers: { "User-Agent": ctx.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("dwd", "Bright Sky isn't responding", { cause });
  }

  let warnings: SourceWarning[];
  if (status === 404 && isOutsideDwd(body)) {
    warnings = [];
  } else if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("dwd", `Bright Sky answered with HTTP ${status}`);
  } else {
    try {
      warnings = parseBrightSkyAlerts(body);
    } catch (cause) {
      throw new SourceUnavailableError("dwd", "Bright Sky's alerts response couldn't be parsed", { cause });
    }
  }
  return {
    source: "dwd",
    warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt).toISOString(),
  };
}

function isOutsideDwd(body: string): boolean {
  try {
    const detail = (JSON.parse(body) as { detail?: unknown }).detail;
    return typeof detail === "string" && detail.includes("not covered by the DWD");
  } catch {
    return false;
  }
}

export const dwdWarnings: PointWarningsAdapter = {
  id: "dwd",
  kind: NATIONAL_WARNINGS_KINDS.dwd,
  fetchWarnings: fetchDwdWarnings,
};
