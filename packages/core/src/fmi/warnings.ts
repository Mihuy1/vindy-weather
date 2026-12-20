import { SourceUnavailableError } from "../errors.ts";
import { NATIONAL_WARNINGS_KINDS } from "../policy.ts";
import type { FeedWarningsAdapter, FetchContext, SourceWarnings } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import { parseFmiWarnings } from "./warnings-parse.ts";

export const FMI_WARNINGS_URL = "https://alerts.fmi.fi/cap/feed/atom_en-GB.xml";

const TIMEOUT_MS = 10_000;

async function fetchFmiWarnings(ctx: FetchContext): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(FMI_WARNINGS_URL, {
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

  let warnings;
  try {
    warnings = parseFmiWarnings(body);
  } catch (cause) {
    throw new SourceUnavailableError("fmi", "FMI's warnings couldn't be parsed", { cause });
  }
  return {
    source: "fmi",
    warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt).toISOString(),
  };
}

export const fmiWarnings: FeedWarningsAdapter = {
  id: "fmi",
  kind: NATIONAL_WARNINGS_KINDS.fmi,
  fetchWarnings: fetchFmiWarnings,
};
