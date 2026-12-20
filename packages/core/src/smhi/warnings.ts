import { SourceUnavailableError } from "../errors.ts";
import { NATIONAL_WARNINGS_KINDS } from "../policy.ts";
import type { FeedWarningsAdapter, FetchContext, SourceWarnings } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import { parseSmhiWarnings } from "./warnings-parse.ts";

export const SMHI_WARNINGS_URL = "https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json";

const TIMEOUT_MS = 10_000;

async function fetchSmhiWarnings(ctx: FetchContext): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(SMHI_WARNINGS_URL, {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("smhi", "SMHI isn't responding", { cause });
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("smhi", `SMHI answered with HTTP ${status}`);
  }

  let warnings;
  try {
    warnings = parseSmhiWarnings(body);
  } catch (cause) {
    throw new SourceUnavailableError("smhi", "SMHI's warnings couldn't be parsed", { cause });
  }
  return {
    source: "smhi",
    warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt).toISOString(),
  };
}

export const smhiWarnings: FeedWarningsAdapter = {
  id: "smhi",
  kind: NATIONAL_WARNINGS_KINDS.smhi,
  fetchWarnings: fetchSmhiWarnings,
};
