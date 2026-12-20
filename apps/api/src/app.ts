import { zValidator } from "@hono/zod-validator";
import {
  BoundariesUnavailableError,
  buildForecast,
  coveringSources,
  createRegionLookup,
  currentWarnings,
  DEFAULT_NOMINATIM_URL,
  defaultSource,
  dwd,
  dwdWarnings,
  fmi,
  fmiRadar,
  fmiWarnings,
  librewxr,
  METEOALARM_WARNINGS,
  metie,
  metieWarnings,
  metno,
  metnoWarnings,
  NominatimUnavailableError,
  nws,
  nwsWarnings,
  OPEN_METEO_GEOCODING_ATTRIBUTION,
  openmeteo,
  OutOfCoverageError,
  RADAR_SOURCE_NAMES,
  radarSource,
  smhi,
  smhiWarnings,
  SOURCE_NAMES,
  SourceUnavailableError,
  userAgent,
  WARNINGS_MAX_AGE,
  warningsAt,
  warningsSource,
  type Attribution,
  type BoundaryFileReader,
  type Coordinates,
  type FetchContext,
  type PlaceSearchResponse,
  type RadarAdapter,
  type RadarSourceId,
  type SourceAdapter,
  type SourceId,
  type SourceKind,
  type SourceRadar,
  type SourceWarning,
  type UiLanguage,
  type Warning,
  type WarningsAdapter,
  type WarningsSourceId,
  type Wrapper,
} from "@vindy/core";
import { Hono } from "hono";
import { z } from "zod";
import { createLookupCache, createMemoryCache, type ForecastCache } from "./cache.ts";
import type { Config } from "./config.ts";
import { FORECAST_CACHE_VERSION, createForecastFetcher } from "./forecast-cache.ts";
import { createPlaceFetcher } from "./place-cache.ts";
import { createRadarFetcher } from "./radar-cache.ts";
import { createReverseFetcher } from "./reverse-cache.ts";
import { createSearchFetcher } from "./search-cache.ts";
import { WARNINGS_CACHE_VERSION, createWarningsFetcher } from "./warnings-cache.ts";

export interface AppDeps {
  config: Config;
  fetch: typeof fetch;
  cache?: ForecastCache;
  now?: () => Date;
  adapters?: Partial<Record<SourceId, SourceAdapter>>;
  forecastCacheVersion?: number;
  warningsCacheVersion?: number;
  warningsAdapters?: Partial<Record<WarningsSourceId, WarningsAdapter>>;
  readBoundaryFile?: BoundaryFileReader;
}

export interface ErrorBody {
  error: string;
  source?: SourceId | WarningsSourceId | RadarSourceId;
}

export type RadarResponse = SourceRadar;

export interface SourceSummary {
  id: SourceId;
  name: string;
  kind: SourceKind;
  attribution: Attribution;
  wrapper?: Wrapper;
}

export interface SourcesResponse {
  defaultSource: SourceId;
  sources: SourceSummary[];
}

export type WarningsResponse =
  | { warnings: [] }
  | { source: WarningsSourceId; fetchedAt: string; expiresAt?: string; warnings: Warning[] };

const WARNINGS_ADAPTERS: Partial<Record<WarningsSourceId, WarningsAdapter>> = {
  fmi: fmiWarnings,
  smhi: smhiWarnings,
  metno: metnoWarnings,
  nws: nwsWarnings,
  dwd: dwdWarnings,
  metie: metieWarnings,
  ...Object.fromEntries(METEOALARM_WARNINGS.map((adapter) => [adapter.id, adapter])),
};

const RADAR_ADAPTERS: Partial<Record<RadarSourceId, RadarAdapter>> = {
  fmi: fmiRadar,
  librewxr,
};

const DEFAULT_ADAPTERS: Partial<Record<SourceId, SourceAdapter>> = { fmi, smhi, metno, nws, dwd, metie, openmeteo };
const SOURCE_IDS = ["fmi", "smhi", "metno", "nws", "dwd", "metie", "openmeteo"] as const satisfies readonly SourceId[];
const UI_LANGUAGES = ["en", "fi", "sv", "nb"] as const satisfies readonly UiLanguage[];
const uiLanguage = z.enum(UI_LANGUAGES, `must be one of: ${UI_LANGUAGES.join(", ")}`).default("en");

function coordinate(min: number, max: number) {
  return z
    .string()
    .regex(/^-?\d+(\.\d+)?$/, "must be a decimal number")
    .transform(Number)
    .pipe(z.number().min(min).max(max));
}

const countryCode = z
  .string()
  .regex(/^[A-Za-z]{2}$/, "must be a two-letter ISO country code")
  .transform((value) => value.toUpperCase());

const sourcesQuery = z.object({
  country: countryCode,
  lat: coordinate(-90, 90),
  lon: coordinate(-180, 180),
});

const warningsQuery = sourcesQuery.extend({
  lang: uiLanguage,
});

const searchQuery = z.object({
  q: z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "must not be empty").max(100, "must be at most 100 characters")),
  lang: uiLanguage,
});

const MAX_INT32 = 2_147_483_647;

const placeQuery = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d*$/, "must be a positive integer")
    .refine((value) => Number(value) <= MAX_INT32, "must be a valid place id"),
  lang: uiLanguage,
});

const reverseQuery = z.object({
  lat: coordinate(-90, 90),
  lon: coordinate(-180, 180),
  lang: uiLanguage,
});

const radarQuery = z.object({
  country: countryCode,
});

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function forecastQuerySchema(adapterIds: SourceId[]) {
  const message = `must be one of: ${adapterIds.join(", ")}`;
  return z.object({
    source: z.enum(SOURCE_IDS, message).refine((id) => adapterIds.includes(id), message),
    lat: coordinate(-90, 90),
    lon: coordinate(-180, 180),
    tz: z.string().refine(isTimeZone, "must be an IANA time zone"),
  });
}

export function createApp({
  config,
  fetch,
  now = () => new Date(),
  cache = createMemoryCache(now),
  adapters = DEFAULT_ADAPTERS,
  forecastCacheVersion = FORECAST_CACHE_VERSION,
  warningsCacheVersion = WARNINGS_CACHE_VERSION,
  warningsAdapters = {},
  readBoundaryFile = async (path) => {
    throw new Error(`This instance has no boundary files (asked for ${path})`);
  },
}: AppDeps) {
  const ctx: FetchContext = {
    fetch,
    userAgent: userAgent(config.contact),
    now,
    lookupCache: createLookupCache(cache, now),
  };
  const getForecast = createForecastFetcher(cache, forecastCacheVersion);
  const getSearch = createSearchFetcher(cache);
  const getPlace = createPlaceFetcher(cache);
  const getRadar = createRadarFetcher(cache);
  const getReverse = createReverseFetcher(cache);
  const getWarnings = createWarningsFetcher(cache, warningsCacheVersion);
  const allWarningsAdapters = { ...WARNINGS_ADAPTERS, ...warningsAdapters };
  const regionsAt = createRegionLookup(readBoundaryFile);

  async function regionsForWarnings(
    adapter: WarningsAdapter,
    warnings: readonly SourceWarning[],
    coordinates: Coordinates,
  ): Promise<ReadonlySet<string>> {
    const codes = new Set(warnings.flatMap((warning) => warning.regionCodes ?? []));
    if (codes.size === 0) return codes;
    if (adapter.kind !== "feed" || !adapter.boundaries) {
      throw new Error(`${adapter.id} warnings have region codes but no boundary dataset`);
    }
    return regionsAt(adapter.boundaries, coordinates, codes);
  }
  const nominatimUrl = config.nominatimUrl === undefined ? DEFAULT_NOMINATIM_URL : config.nominatimUrl;
  const registeredAdapters = SOURCE_IDS.flatMap((id) => {
    const adapter = adapters[id];
    return adapter ? [adapter] : [];
  });
  const adapterIds = registeredAdapters.map((adapter) => adapter.id);
  const forecastQuery = forecastQuerySchema(adapterIds);

  return new Hono()
    .basePath("/api")
    .onError((err, c) => {
      console.error(err);
      return c.json({ error: "Something went wrong" } satisfies ErrorBody, 500);
    })
    .get("/health", (c) => c.json({ ok: true }))
    .get(
      "/sources",
      zValidator("query", sourcesQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      (c) => {
        const { country, lat, lon } = c.req.valid("query");
        const place = { country, coordinates: { lat, lon } };
        const sources: SourceSummary[] = coveringSources(place, registeredAdapters).map((adapter) => ({
          id: adapter.id,
          name: SOURCE_NAMES[adapter.id],
          kind: adapter.kind,
          attribution: adapter.attribution,
          ...(adapter.wrapper && { wrapper: adapter.wrapper }),
        }));
        return c.json({ defaultSource: defaultSource(country), sources } satisfies SourcesResponse, 200);
      },
    )
    .get(
      "/warnings",
      zValidator("query", warningsQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      async (c) => {
        const { country, lat, lon, lang } = c.req.valid("query");
        const source = warningsSource(country);
        const adapter = source === undefined ? undefined : allWarningsAdapters[source.id];
        if (!source || !adapter) return c.json({ warnings: [] } satisfies WarningsResponse, 200);
        try {
          const sourceWarnings = await getWarnings(adapter, { lat, lon }, ctx, lang);
          const at = now();
          const current = currentWarnings(sourceWarnings.warnings, at);
          const regionsHere = await regionsForWarnings(adapter, current, { lat, lon });
          const earlyFeedExpiry = adapter.kind === "feed" &&
            Date.parse(sourceWarnings.expiresAt) < Date.parse(sourceWarnings.fetchedAt) + WARNINGS_MAX_AGE;
          const response: WarningsResponse = {
            source: sourceWarnings.source,
            fetchedAt: sourceWarnings.fetchedAt,
            ...(earlyFeedExpiry && { expiresAt: sourceWarnings.expiresAt }),
            warnings: warningsAt(current, { lat, lon }, at, lang, regionsHere),
          };
          return c.json(response, 200);
        } catch (err) {
          if (err instanceof SourceUnavailableError || err instanceof BoundariesUnavailableError) {
            console.warn(err);
            return c.json(
              { error: `${source.name} isn't responding`, source: source.id } satisfies ErrorBody,
              502,
            );
          }
          throw err;
        }
      },
    )
    .get(
      "/search",
      zValidator("query", searchQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      async (c) => {
        const { q, lang } = c.req.valid("query");
        if (q.length === 1) {
          return c.json(
            { results: [], attribution: OPEN_METEO_GEOCODING_ATTRIBUTION } satisfies PlaceSearchResponse,
            200,
          );
        }
        try {
          const response = await getSearch(q, lang, ctx);
          return c.json(response, 200);
        } catch (err) {
          if (err instanceof SourceUnavailableError) {
            console.warn(err);
            return c.json(
              { error: `${SOURCE_NAMES.openmeteo} isn't responding`, source: err.source } satisfies ErrorBody,
              502,
            );
          }
          throw err;
        }
      },
    )
    .get(
      "/place",
      zValidator("query", placeQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      async (c) => {
        const { id, lang } = c.req.valid("query");
        try {
          const place = await getPlace(id, lang, ctx);
          if (place === null) {
            return c.json({ error: "Place not found" } satisfies ErrorBody, 404);
          }
          return c.json(place, 200);
        } catch (err) {
          if (err instanceof SourceUnavailableError) {
            console.warn(err);
            return c.json(
              { error: `${SOURCE_NAMES.openmeteo} isn't responding`, source: err.source } satisfies ErrorBody,
              502,
            );
          }
          throw err;
        }
      },
    )
    .get(
      "/reverse",
      async (c, next) => {
        if (nominatimUrl === null) {
          return c.json({ error: "Current location isn't available on this instance" } satisfies ErrorBody, 404);
        }
        await next();
      },
      zValidator("query", reverseQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      async (c) => {
        if (nominatimUrl === null) {
          return c.json({ error: "Current location isn't available on this instance" } satisfies ErrorBody, 404);
        }
        const { lat, lon, lang } = c.req.valid("query");
        try {
          const place = await getReverse(nominatimUrl, { lat, lon }, lang, ctx);
          if (place === null) {
            return c.json({ error: "No place found here" } satisfies ErrorBody, 422);
          }
          return c.json(place, 200);
        } catch (err) {
          if (err instanceof NominatimUnavailableError) {
            console.warn(err);
            return c.json({ error: "Nominatim isn't responding" } satisfies ErrorBody, 502);
          }
          throw err;
        }
      },
    )
    .get(
      "/forecast",
      zValidator("query", forecastQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      async (c) => {
        const { source, lat, lon, tz } = c.req.valid("query");
        const adapter = adapters[source];
        if (!adapter) {
          return c.json(
            { error: `Invalid query. source: must be one of: ${adapterIds.join(", ")}` } satisfies ErrorBody,
            400,
          );
        }
        const name = SOURCE_NAMES[source];
        try {
          const sourceForecast = await getForecast(adapter, { lat, lon }, ctx);
          return c.json(buildForecast(sourceForecast, tz, now()), 200);
        } catch (err) {
          if (err instanceof OutOfCoverageError) {
            return c.json({ error: `${name} doesn't cover this place`, source } satisfies ErrorBody, 422);
          }
          if (err instanceof SourceUnavailableError) {
            console.warn(err);
            return c.json({ error: `${name} isn't responding`, source } satisfies ErrorBody, 502);
          }
          throw err;
        }
      },
    )
    .get(
      "/radar",
      zValidator("query", radarQuery, (result, c) => {
        if (!result.success) {
          const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`);
          return c.json({ error: `Invalid query. ${problems.join("; ")}` } satisfies ErrorBody, 400);
        }
      }),
      async (c) => {
        const { country } = c.req.valid("query");
        const source = radarSource(country);
        const adapter = RADAR_ADAPTERS[source];
        if (!adapter) {
          throw new Error(`No radar adapter registered for ${source}`);
        }
        try {
          const radar = await getRadar(adapter, ctx);
          return c.json(radar satisfies RadarResponse, 200);
        } catch (err) {
          if (err instanceof SourceUnavailableError) {
            console.warn(err);
            return c.json(
              { error: `${RADAR_SOURCE_NAMES[source]} isn't responding`, source: err.source } satisfies ErrorBody,
              502,
            );
          }
          throw err;
        }
      },
    );
}

export type AppType = ReturnType<typeof createApp>;
