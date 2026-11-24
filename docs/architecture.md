# Architecture

> Status: **Agreed** (2026-11-23). Follows from [PRD.md](PRD.md). Hard-to-reverse choices are recorded in [adr/](adr/). Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Overview

```
                  ┌────────────────────── one backend process (instance) ────────────────────┐
 Browser (PWA) ──▶│  Hono app                                                                │
  React + Vite    │   ├─ static files (built web app, falls back to index.html)              │
                  │   └─ /api/*  ──▶ packages/core adapters ──▶ FMI · SMHI · MET · NWS · Open-Meteo
                  │                 └─ Cache (until the source's own expiry)                 │
                  └──────────────────────────────────────────────────────────────────────────┘
                  Runs as: Docker on the laptop (main)  |  Cloudflare Worker (alternative)

 Browser ──▶ FMI WMS / NOAA ImageServer     (radar tiles loaded directly, after v1)
```

## Repo layout

pnpm workspaces. No Turborepo or Nx.

```
vindy-weather/
├── apps/
│   ├── web/              React + Vite + TypeScript + vite-plugin-pwa
│   └── api/              Hono app, run by Node straight from TypeScript (no build step)
│       ├── src/app.ts        routes, same for every deployment, exports AppType
│       ├── src/node.ts       entry point: @hono/node-server + serveStatic + SQLite
│       └── src/worker.ts     entry point: Cloudflare Worker + static assets + Cache API/KV
├── packages/
│   └── core/             source adapters, common types, conditions, daily calculation, coverage
├── docker-compose.yml
├── Dockerfile
└── docs/
```

## packages/core

Plain TypeScript with no Node- or Workers-specific APIs, so it runs on Node, Workers and in the browser.

The shared contract lives in `src/types.ts`, `src/conditions.ts` and `src/errors.ts`. In short:

```ts
export type SourceId = "fmi" | "smhi" | "metno" | "nws" | "openmeteo";

// What coverage is checked against: a place's country and coordinates.
export interface PlaceRef {
  country: string; // ISO 3166-1 alpha-2
  coordinates: Coordinates; // { lat, lon }
}

export interface SourceAdapter {
  id: SourceId;
  kind: "official" | "aggregator";
  attribution: Attribution; // { text, url }
  covers(place: PlaceRef): boolean;
  // Throws OutOfCoverageError or SourceUnavailableError, never anything HTTP-specific.
  // previous: the expired SourceForecast from the cache, for a "changed since?" request (ADR 0009). Sources without one ignore it.
  fetchForecast(coordinates: Coordinates, ctx: FetchContext, previous?: SourceForecast): Promise<SourceForecast>;
}

// What an adapter returns: every forecast interval, with no time zone,
// so it can be cached by source and coordinates alone.
export interface SourceForecast {
  source: SourceId;
  coordinates: Coordinates; // rounded to 4 decimals
  intervals: ForecastInterval[]; // every forecast interval, in order: 1, 3, 6 or 12 hours each (ADR 0008)
  lastModified?: string; // the source's Last-Modified, for the next "changed since?" request
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string; // the source's cache headers, capped at 1 hour (1 hour if it sends none)
}

// What the route returns: buildForecast(sourceForecast, timeZone, now).
export interface Forecast {
  source: SourceId;
  coordinates: Coordinates;
  timeZone: string; // the place's IANA time zone
  current: HourlyPoint; // the current hour
  hourly: HourlyPoint[]; // the next 48 hours, starting with the current hour
  daily: DailyPoint[]; // today (the whole day, past hours included) and later days, at most 10 in all
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}
// ForecastInterval: an HourlyPoint plus durationHours (1, 3, 6 or 12). time is the interval's start;
// precipitation is the total over the whole interval. current and hourly use one-hour intervals only.
// HourlyPoint: time and condition are required. isDaylight and every other field
// (temperature, feelsLike, wind, precipitation, humidity, pressure, cloudCover) are optional.
// DailyPoint: date and condition are required. temperatureMin/Max and precipitation are optional.
// A field is absent if the source doesn't provide it. Never estimate it (PRD principle 6).
```

- **Units and times:** metric only (°C, m/s, mm, hPa, %), and every time is a UTC ISO string. The app converts to the user's unit system and the place's time zone. The backend never converts.
- **Conditions:** one shared condition list, based on FMI's SmartSymbol codes and the Meteocons icon set and ordered from least to most severe: sky cover, then visibility obscurations (haze, fog, dust, smoke), then intensity, then type at the same intensity (rain < sleet < snow), with hail, ice and thunder on top. The order only breaks ties for the daily condition. It grows only when a source needs a condition it lacks. Each adapter converts its source symbols into a `Condition`. The source symbols are FMI SmartSymbol, MET Norway symbol_code, SMHI's symbol codes, NWS icon descriptions and WMO codes (Open-Meteo). Every source symbol maps to exactly one condition. An unknown source symbol is a parsing failure, never a guess.
- **Daylight:** day and night are not separate conditions. Each hour carries a daylight flag (`isDaylight`), and the app picks the day or night Meteocons icon for the condition. Where a source marks night in its source symbol (FMI adds 100 to the code, MET Norway ends it with `_night`, Open-Meteo sends `is_day`), the adapter maps the symbol to the day condition and sets daylight from it. Where the source doesn't mark it (SMHI, NWS, and MET Norway symbols without a `_day`, `_night` or `_polartwilight` suffix, such as `cloudy` or `rain`), the adapter uses core's `isDaylight(coordinates, time)` (`packages/core/src/daylight.ts`): the sun's elevation from the standard NOAA solar-position formula at the middle of the hour (`time + 30 minutes`), with daylight above −0.833°. That's astronomy, not an estimate of the weather.
- **Source symbols without a matching condition:** each maps to the nearest condition that is still true. Every "…and thunder" variant (MET, SMHI 11 and 21, WMO 95–99) becomes `thundershowers`, because thunder outranks the precipitation type. A new condition is added only when no existing one is true (e.g. NWS `smoke`, `haze`, `dust`), at its place in the severity order. NWS's `hot`, `cold` and `wind_*` icons describe temperature or wind, so they map by their sky part. Each adapter's table is reviewed in its own PR.
- **Daily calculation:** `dailyFromHourly` calculates **every** source's daily forecast from its forecast intervals. A source's own daily values are never used, see [ADR 0008](adr/0008-forecast-intervals-and-calculated-daily-values.md). It groups intervals into days in the place's time zone and gives, for each day, the minimum and maximum temperature, the total precipitation and the daily condition: the most common condition between 06:00 and 18:00 local time, with ties going to the more severe one. An interval counts once for each of its hours inside that window, its precipitation total goes to the day it starts in, and minimum and maximum come from the intervals' values only. A partial day (the first, if the source lacks past hours, or the last) with no hours in that window uses all of its intervals instead. The daily forecast has at most 10 days. These are calculations on the source's own numbers, not estimates (PRD principle 6). There is no published standard for a daily condition: Open-Meteo uses the most severe, FMI's website the source symbol at 15:00, NWS gives precipitation priority. "Most common" was chosen because "most severe" makes a mostly fine day look bad.
- **Coverage by place:** `covers(place)` takes the place's country and coordinates, not just coordinates, because some coverage follows countries rather than a shape on the map. If the source itself answers that it has no data for a point near the edge, the adapter still throws an out-of-coverage error.

  | Source | Covers |
  |---|---|
  | FMI | FI, SE, NO, DK, EE, LV, LT |
  | SMHI | FI, SE, NO, DK, EE, LV, LT (its real area is an irregular shape; edge points such as Svalbard get SMHI's 404) |
  | MET Norway | everywhere |
  | NWS | US, PR, VI, GU, AS, MP |
  | Open-Meteo | only countries with no national source (ADR 0004) |
- **Defaults:** `defaultSource(country)` and `coveringSources(place)` drive the `/api/sources` route.
- **Errors:** adapters know nothing about HTTP status codes. They throw only two typed errors: `OutOfCoverageError` when the source doesn't cover the place, and `SourceUnavailableError` when the source is down, times out or returns a response that can't be parsed. Anything else they throw is a bug.
- **Warnings adapters:** each country's adapter returns warnings in one format, parsed from the source's CAP feed or API.
- **`FetchContext`** carries `fetch`, the User-Agent (built from the required `CONTACT` setting) and the clock `now()`, so adapters never read the time themselves.

### Other adapters

Each one follows the FMI pattern: a pure parser, a thin fetch step, saved real responses and a `record-<source>.ts` script. Facts in [sources.md](sources.md).

- **MET Norway:** Locationforecast 2.0 `/complete`, without `altitude`. One-hour intervals for about 2.5 days, then 6-hour intervals. Feels-like comes from `apparent_air_temperature` when it's present (live responses have it, MET's docs don't). `_night` and `_polartwilight` mean no daylight, `_day` means daylight, and symbols without a suffix take daylight from `isDaylight`. Trailing entries with only `instant` values are dropped. Sends `If-Modified-Since`.
- **SMHI:** SNOW1g v1. Each `time` marks the **end** of its interval, so the adapter converts it to the start. Intervals run 1 h, then 3, 6 and 12 h. Cloud cover in oktas is converted to %. Daylight comes from `isDaylight`. Its 404 "out of bounds" becomes `OutOfCoverageError`.
- **Open-Meteo:** `past_hours=25&forecast_hours=264`, unix times, wind in m/s, the default `best_match` models. Not `forecast_days`, which is ignored once `past_hours` is set. Trailing `null` hours are dropped. It sends no cache headers, so the expiry is one hour.
- **NWS:** `/points` gives the place's forecast office grid cell (cached for 24 hours under `nws:point:{lat},{lon}` in the same backend `Cache` via `FetchContext.lookupCache`), then that cell's `/forecast/hourly?units=si`. The condition comes from the icon code, with the intensity from "Light" or "Heavy" in `shortForecast`. Wind is converted from km/h strings to m/s. Daylight comes from `isDaylight`. No precipitation amount, gusts, pressure or cloud cover. Sends `If-Modified-Since`. See [ADR 0010](adr/0010-nws-hourly-forecast-not-raw-grid.md). Its 404 `InvalidPoint` becomes `OutOfCoverageError`.

### FMI adapter

- Requests FMI's meteorologist-edited Scandinavian point forecast in its **`multipointcoverage`** format: about 42 KB for the full forecast, against about 2.2 MB for the `simple` format, and it includes the place name and time zone. One request asks for one-hour intervals, with only the parameters the common format needs, from 25 hours before the current hour for 12 days. The past hours make today's row in the daily forecast cover the whole local day in any time zone, without the request depending on the time zone. It asks for 12 days because without an end time FMI returns only 72 hours; the hours past the end of FMI's forecast come back as `NaN`. SmartSymbol is the source symbol. Details in [sources.md](sources.md#fmi-finnish-meteorological-institute).
- Parsed by a **hand-written scanner, not an XML library.** fast-xml-parser took about 39 ms on the `simple` response, against about 1 ms for a small scanner.
- Two parts: a pure parser that turns the FMI response and coordinates into a `SourceForecast` without touching the network, and a thin fetch step that builds the request and passes the response to the parser.
- FMI returns `NaN` for hours outside its forecast. Those leading and trailing hours are dropped. An all-`NaN` hour between forecast hours is a parsing failure, and any other `NaN` means that field is absent.
- FMI's out-of-coverage answer (HTTP 400, "No data available") becomes `OutOfCoverageError`. Any other HTTP 400 means our request was wrong, so it's a plain error (a bug, 500), not `SourceUnavailableError`.

## API (apps/api)

Hono, with requests validated by zod through `@hono/zod-validator`. The frontend calls it through Hono's typed client, `hc<AppType>`, so request and response types are shared with the backend.

| Route                              | Purpose                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/forecast?source&lat&lon&tz` | Forecast from the requested source, in the common format                |
| `GET /api/sources?country&lat&lon` | Sources that cover this place, plus its default source                     |
| `GET /api/warnings?lat&lon`        | Official warnings from the national source of the point's country         |
| `GET /api/search?q`                | Place search through Open-Meteo geocoding, results include each place's time zone |

**Every forecast, warnings and search request goes through the backend.** The browser never calls a weather source directly, except radar tiles after v1.

### Forecast route

- `source`, `lat`, `lon` and `tz` are all required. `tz` is the place's IANA time zone, which the app always knows: search returns it, and the browser provides it for the current location.
- The route validates the query, calls the adapter, then builds the forecast with `buildForecast(sourceForecast, timeZone, now)`: the current hour, the next 48 hours, and the daily forecast from today (the whole local day) onward. It returns the forecast as JSON.
- The daily calculation runs **after** the cache (once there is one), so the cache stays keyed by source and coordinates only, whatever the place's time zone.
- Adapters throw typed errors, and only the route turns them into status codes:

  | Status | When |
  |---|---|
  | 400 | The query is invalid: missing, out-of-range or non-decimal coordinates, an unknown or unregistered source, or an invalid time zone. |
  | 422 | The adapter throws `OutOfCoverageError`. |
  | 502 | The adapter throws `SourceUnavailableError`: the source is down, times out, or returns a response that can't be parsed. |
  | 500 | Anything else, which is a bug. |

- Error bodies are `{ error, source? }`: a short message such as "FMI doesn't cover this place" or "FMI isn't responding", with `source` set on 422 and 502. The 500 body says only "Something went wrong", with no details.

### Sources route

- `GET /api/sources?country&lat&lon`: `country` (a two-letter ISO 3166-1 alpha-2 country code, case-insensitive), `lat` and `lon` are all required. Invalid queries return HTTP 400 with `{ error }`.
- Returns `{ defaultSource, sources }`: `defaultSource` is the place's default source from `defaultSource(country)`, and `sources` is every registered adapter whose `covers(place)` is true, each with `{ id, name, kind, attribution }`.
- With all v1 adapters registered, `defaultSource` is always one of the returned covering sources.

### Search route

- `GET /api/search?q`: required `q` query parameter, normalized by trimming leading and trailing whitespace and collapsing internal whitespace runs. Missing, blank, or over-100-character queries return HTTP 400 with `{ error }`.
- Normalized 1-character queries return HTTP 200 `{ results: [], attribution }` immediately without calling Open-Meteo or writing to the cache.
- Longer queries call Open-Meteo geocoding (`count=10`, `language=en`, `format=json`) through the backend `Cache` under `search:{lowercased normalized q}`, with expiry set to `min(upstream max-age, 24 hours)` (defaulting to 24 hours when absent or invalid), no post-expiry retention, caching of empty result sets, and in-flight request deduplication. Expired entries are never served when Open-Meteo fails.
- Returns `{ results, attribution }` where each result has `{ id, name, region?, country, countryName?, coordinates, timeZone }` with coordinates rounded to 4 decimal places. Entries missing a valid two-letter `country_code`, a valid IANA time zone, or finite coordinates are dropped; all GeoNames feature types and upstream ordering are preserved. The route does not include `defaultSource` or covering sources.
- Error mapping matches the forecast route: `SourceUnavailableError` returns HTTP 502 `{ error: "Open-Meteo isn't responding", source: "openmeteo" }`, and upstream HTTP 400 or unexpected errors return HTTP 500 `{ error: "Something went wrong" }`.

### Deployment interfaces

`app.ts` only uses these interfaces. Each entry point supplies its own implementations. The app factory is `createApp({ config, fetch, cache?, now?, adapters? })`: each entry point passes the real `fetch` (the Worker wraps it so it isn't called unbound) and its cache implementation, and tests pass a fake `fetch`, an in-memory cache, a pinned `now`, and custom source adapters when needed.

| Interface                              | Node (self-hosted) | Cloudflare                                         |
| -------------------------------------- | ------------------ | -------------------------------------------------- |
| `Cache` (get/put with expiry)          | SQLite table (`node:sqlite`) | Cache API (`caches.default`); KV fallback if `workers.dev` does not cache |
| `Store` (push subscriptions, after v1) | SQLite table       | KV                                                 |
| `Scheduler` (warning checks, after v1) | `node-cron`        | Cron Triggers                                      |
| Config / secrets                       | `.env`             | Worker vars and secrets                            |
| Static files                           | `serveStatic`      | Static assets, with `run_worker_first: ["/api/*"]` |

### Caching and source etiquette

- Coordinates are rounded to **4 decimal places** before fetching and before building the cache key (MET Norway rejects more precise coordinates).
- Cache entries live until their expiry: the source's `Expires` / `Cache-Control` time, capped at **one hour**. The cap exists because FMI sends 6 hours but regenerates the start of its forecast about hourly, see [sources.md](sources.md#fmi-finnish-meteorological-institute).
- The cache wraps `fetchForecast` in the route, keyed by source and rounded coordinates, and stores the `SourceForecast`. For adapters that need a secondary lookup (NWS's 24-hour `/points` grid cell URL), `app.ts` exposes a minimal `LookupCache` (`get`/`put` of strings with expiry) on `FetchContext` backed by the same `Cache` under a distinct key prefix (`nws:point:{lat},{lon}`), so it works identically on memory, SQLite, and Cloudflare without coupling adapters to the forecast cache wrapper. The daily calculation runs after the forecast cache.
- An expired entry is kept for 24 hours so MET Norway and NWS can be asked "changed since?" (`If-Modified-Since`). On a 304 the stored forecast gets a new expiry. An expired entry is never served: a failing source still gets 502. Requests for an entry already being fetched wait for that fetch. See [ADR 0009](adr/0009-cache-keeps-expired-entries-but-never-serves-them.md).
- Every outgoing request sends a User-Agent built from the **required `CONTACT` setting**, and the backend refuses to start without it. The code never contains anyone's contact details.

## Web app (apps/web)

- React + Vite + TypeScript, installable and offline-capable through vite-plugin-pwa.
- Places (each with its place source), the unit system and cached forecasts are kept in browser storage (IndexedDB). No accounts.
- Refresh rule: when the app or a place is opened and the cached forecast has expired, plus pull-to-refresh.
- Translation is set up from day one, with English only in v1.
- Browsers: iOS Safari 16.4 or later, plus current Chrome, Edge and Firefox.
- After v1, the radar map uses MapLibre GL JS with FMI WMS / NOAA ImageServer as raster sources, loaded directly by the browser (both allow cross-origin requests).

## Deployment

- **Main: the self-hosted deployment.** `docker compose up` runs one container, with a mounted folder holding the SQLite file. It restarts automatically. The app serves plain HTTP inside the container. HTTPS and how it's reached from outside are up to the operator, see [self-hosting.md](self-hosting.md). This instance's operator (the author) uses private Tailscale (`tailscale serve`).
- **Alternative: the Cloudflare deployment** (Workers free plan), a single Worker serving both the website and the API at `*.workers.dev`. CI builds it, but nothing deploys there unless the operator chooses to.
- **CI:** GitHub Actions runs the tests on every push and builds both deployments. The repo is private for now, and the free plan includes 2,000 Actions minutes a month for private repos, so it stays $0. The repo goes public along with the app.

## Testing

- Vitest.
- Each adapter is tested against **saved real responses** from its source, so a test fails if the source changes its format. A script re-downloads them into the core package's test fixtures.
- Route tests run against `app.ts` with in-memory versions of the interfaces and a fake `fetch` that returns the saved responses. They go through the forecast route (request in, response out), not the parser's internals.
- The shared daily calculation is tested on its own with hand-made forecast intervals: 1-, 3-, 6- and 12-hour intervals weighted by their hours inside 06:00–18:00, intervals crossing local midnight, precipitation assigned by interval start, the 10-day cap, time zones far from UTC, the day the clocks change, ties, a partial first or last day and missing values.
- A benchmark parses the saved Helsinki full-forecast response from FMI and fails if the median parse time exceeds 5 ms.

## Known risks

1. **FMI XML on the Workers free plan:** converting the XML could exceed the 10 ms CPU limit per request. This doesn't affect self-hosting. Largely addressed: the `multipointcoverage` format is about 50 times smaller than `simple`, and a hand-written scanner took about 1 ms even on the large `simple` response, against about 39 ms for fast-xml-parser. The parser benchmark (median under 5 ms) guards it. It is a guide, not a Cloudflare measurement, because local `wrangler dev` doesn't enforce CPU limits. A real measurement on Cloudflare is done only if the operator decides to run the Cloudflare deployment. Options if it's ever too slow: request fewer fields, cache the converted result, or use the paid plan.
2. **SMHI** retired PMP3g on 2026-03-31. Use SNOW1g v1. Its older docs are out of date.
3. **Sources changing their terms or formats.** The saved-response tests catch format changes. Each source sits behind its own adapter so it can be replaced.
4. **The Cache API on `*.workers.dev`:** Cloudflare documents it as working on custom domains and says nothing about `workers.dev`, which the Cloudflare deployment uses. If it's a no-op there, the Worker runs without a cache. Checked only if the operator runs the Cloudflare deployment. The fallback is KV, which allows 1,000 writes a day on the free plan.
