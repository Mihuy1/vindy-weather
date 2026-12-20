import { regionPolygons } from "./region-polygons.ts";
import { SourceUnavailableError } from "../errors.ts";
import type { FeedWarningsAdapter, FetchContext, SourceWarnings, WarningsSourceId } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import { METEOALARM_COUNTRIES, meteoalarmWarningsSource, type MeteoalarmCountry } from "./countries.ts";
import { parseMeteoalarmWarnings, UnresolvedMeteoalarmAreasError } from "./warnings-parse.ts";

declare const console: { warn(message: string, detail: unknown): void };

const TIMEOUT_MS = 10_000;

export function meteoalarmFeedUrl(feed: string): string {
  return `https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-${feed}`;
}

async function fetchMeteoalarmWarnings(
  { feed, isLand }: MeteoalarmCountry,
  source: WarningsSourceId,
  ctx: FetchContext,
): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  let status: number;
  let body: string;
  try {
    const response = await ctx.fetch(meteoalarmFeedUrl(feed), {
      headers: { "User-Agent": ctx.userAgent, Accept: "*/*" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError(source, "MeteoAlarm isn't responding", { cause });
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError(source, `MeteoAlarm answered with HTTP ${status}`);
  }

  let parsed: ReturnType<typeof parseMeteoalarmWarnings>;
  try {
    parsed = parseMeteoalarmWarnings(body, { now: fetchedAt, isLand, regionPolygons });
  } catch (cause) {
    if (cause instanceof UnresolvedMeteoalarmAreasError) {
      console.warn("Unknown MeteoAlarm land regions", cause.areas);
      throw new SourceUnavailableError(source, "MeteoAlarm's warnings include an area Vindy can't locate", { cause });
    }
    throw new SourceUnavailableError(source, "MeteoAlarm's warnings couldn't be parsed", { cause });
  }
  return {
    source,
    warnings: parsed.warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt, parsed.resolutionExpiresAt).toISOString(),
  };
}

function meteoalarmWarnings(country: MeteoalarmCountry): FeedWarningsAdapter {
  const { id } = meteoalarmWarningsSource(country);
  return {
    id,
    kind: "feed",
    cacheKey: `meteoalarm:${country.feed}`,
    fetchWarnings: (ctx) => fetchMeteoalarmWarnings(country, id, ctx),
  };
}

export const METEOALARM_WARNINGS: readonly FeedWarningsAdapter[] = METEOALARM_COUNTRIES.map(meteoalarmWarnings);
