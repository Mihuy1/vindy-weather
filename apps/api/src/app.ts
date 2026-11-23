import { zValidator } from "@hono/zod-validator";
import {
  buildForecast,
  fmi,
  OutOfCoverageError,
  SourceUnavailableError,
  userAgent,
  type FetchContext,
  type SourceAdapter,
  type SourceId,
} from "@vindy/core";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "./config.ts";

/** What each entry point supplies: the operator's config and each deployment's interfaces. */
export interface AppDeps {
  config: Config;
  fetch: typeof fetch;
  /** The clock. Defaults to the real time; tests pin it. */
  now?: () => Date;
}

/** An error response body. `source` is set when a source caused the error. */
export interface ErrorBody {
  error: string;
  source?: SourceId;
}

/** The sources that have an adapter. Other source ids are rejected as invalid queries. */
const ADAPTERS = { fmi } satisfies Partial<Record<SourceId, SourceAdapter>>;
type AdapterId = keyof typeof ADAPTERS;
const ADAPTER_IDS = Object.keys(ADAPTERS) as [AdapterId, ...AdapterId[]];

const SOURCE_NAMES: Record<SourceId, string> = {
  fmi: "FMI",
  smhi: "SMHI",
  metno: "MET Norway",
  nws: "NWS",
  openmeteo: "Open-Meteo",
};

/** A decimal number in a range. Rejects empty strings, hex, exponents and Infinity, which `Number()` would accept. */
function coordinate(min: number, max: number) {
  return z
    .string()
    .regex(/^-?\d+(\.\d+)?$/, "must be a decimal number")
    .transform(Number)
    .pipe(z.number().min(min).max(max));
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const forecastQuery = z.object({
  source: z.enum(ADAPTER_IDS, `must be one of: ${ADAPTER_IDS.join(", ")}`),
  lat: coordinate(-90, 90),
  lon: coordinate(-180, 180),
  tz: z.string().refine(isTimeZone, "must be an IANA time zone"),
});

/** Routes, independent of the deployment. Each entry point supplies the config and each deployment's interfaces. */
export function createApp({ config, fetch, now = () => new Date() }: AppDeps) {
  const ctx: FetchContext = { fetch, userAgent: userAgent(config.contact), now };

  return new Hono()
    .basePath("/api")
    .onError((err, c) => {
      console.error(err);
      return c.json({ error: "Something went wrong" } satisfies ErrorBody, 500);
    })
    .get("/health", (c) => c.json({ ok: true }))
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
        const name = SOURCE_NAMES[source];
        try {
          const sourceForecast = await ADAPTERS[source].fetchForecast({ lat, lon }, ctx);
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
    );
}

export type AppType = ReturnType<typeof createApp>;
