import { SourceUnavailableError } from "../errors.ts";
import type { BoundaryDataset } from "../boundaries/format.ts";
import { NATIONAL_WARNINGS_KINDS } from "../policy.ts";
import type { FeedWarningsAdapter, FetchContext, SourceWarning, SourceWarnings } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import manifest from "../boundaries/manifest.json" with { type: "json" };
import { parseMetieWarnings } from "./warnings-parse.ts";

export const METIE_WARNINGS_URL = "https://www.met.ie/Open_Data/json/warning_IRELAND.json";

const TIMEOUT_MS = 10_000;

async function fetchMetieWarnings(ctx: FetchContext): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(METIE_WARNINGS_URL, {
      headers: { "User-Agent": ctx.userAgent, Accept: "application/json" },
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

  let warnings: SourceWarning[];
  try {
    warnings = parseMetieWarnings(body);
  } catch (cause) {
    throw new SourceUnavailableError("metie", "Met Éireann's warnings couldn't be parsed", { cause });
  }
  return {
    source: "metie",
    warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt).toISOString(),
  };
}

export function metieRegionWarnings(boundaries: BoundaryDataset): FeedWarningsAdapter {
  return {
    id: "metie",
    kind: NATIONAL_WARNINGS_KINDS.metie,
    boundaries,
    fetchWarnings: fetchMetieWarnings,
  };
}

const counties = manifest.datasets.find(({ id }) => id === "ie-counties");
if (!counties) throw new Error("Missing Irish county boundary pin");
export const metieWarnings = metieRegionWarnings(counties);
