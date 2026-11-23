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
  fetchForecast(coordinates: Coordinates, ctx: FetchContext): Promise<SourceForecast>;
}

// What an adapter returns: every forecast hour, with no time zone,
// so it can be cached by source and coordinates alone.
export interface SourceForecast {
  source: SourceId;
  coordinates: Coordinates; // rounded to 4 decimals
  hours: HourlyPoint[]; // every forecast hour, in order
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
  daily: DailyPoint[]; // today (the whole day, past hours included) and every later forecast day
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}
// HourlyPoint: time and condition are required. isDaylight and every other field
// (temperature, feelsLike, wind, precipitation, humidity, pressure, cloudCover) are optional.
// DailyPoint: date and condition are required. temperatureMin/Max and precipitation are optional.
// A field is absent if the source doesn't provide it. Never estimate it (PRD principle 6).
```

- **Units and times:** metric only (°C, m/s, mm, hPa, %), and every time is a UTC ISO string. The app converts to the user's unit system and the place's time zone. The backend never converts.
- **Conditions:** one shared condition list, based on FMI's SmartSymbol codes and the Meteocons icon set and ordered from least to most severe: intensity first, then type at the same intensity (rain < sleet < snow), with hail, ice and thunder on top. The order only breaks ties for the daily condition. It grows only when a source needs a condition it lacks. Each adapter converts its source symbols into a `Condition`. The source symbols are FMI SmartSymbol, MET Norway symbol_code, SMHI's symbol codes, NWS icon descriptions and WMO codes (Open-Meteo). Every source symbol maps to exactly one condition. An unknown source symbol is a parsing failure, never a guess.
- **Daylight:** day and night are not separate conditions. Each hour carries a daylight flag (`isDaylight`), and the app picks the day or night Meteocons icon for the condition. Where a source marks night in its source symbol (FMI adds 100 to the code, MET Norway ends it with `_night`), the adapter maps the symbol to the day condition and sets daylight to false.
- **Daily calculation:** `dailyFromHourly`, used **per value** for whatever the source doesn't provide itself: a source's own daily values always come first. FMI provides none, so all of its daily values are calculated. It groups hours into days in the place's time zone and gives, for each day, the minimum and maximum temperature, the total precipitation and the daily condition: the most common condition between 06:00 and 18:00 local time, with ties going to the more severe one. A partial day (the first, if the source lacks past hours, or the last) with no hours in that window uses all of its hours instead. Whether MET Norway's 12-hour source symbol counts as its own daily condition is decided in the MET Norway task. These are calculations on the source's own numbers, not estimates (PRD principle 6). There is no published standard for a daily condition: Open-Meteo uses the most severe, FMI's website the source symbol at 15:00, NWS gives precipitation priority. "Most common" was chosen because "most severe" makes a mostly fine day look bad.
- **Coverage by place:** `covers(place)` takes the place's country and coordinates, not just coordinates, because some coverage follows countries rather than a shape on the map. FMI, for example, covers places in FI, SE, NO, DK, EE, LV and LT. If the source itself answers that it has no data for a point near the edge, the adapter still throws an out-of-coverage error.
- **Defaults:** `defaultSource(country)` and `coveringSources(place)` drive the `/api/sources` route.
- **Errors:** adapters know nothing about HTTP status codes. They throw only two typed errors: `OutOfCoverageError` when the source doesn't cover the place, and `SourceUnavailableError` when the source is down, times out or returns a response that can't be parsed. Anything else they throw is a bug.
- **Warnings adapters:** each country's adapter returns warnings in one format, parsed from the source's CAP feed or API.
- **`FetchContext`** carries `fetch`, the User-Agent (built from the required `CONTACT` setting) and the clock `now()`, so adapters never read the time themselves.

### FMI adapter

- Requests FMI's meteorologist-edited Scandinavian point forecast in its **`multipointcoverage`** format: about 42 KB for the full forecast, against about 2.2 MB for the `simple` format, and it includes the place name and time zone. One request asks for hourly steps, with only the parameters the common format needs, from 25 hours before the current hour for 12 days. The past hours make today's row in the daily forecast cover the whole local day in any time zone, without the request depending on the time zone. It asks for 12 days because without an end time FMI returns only 72 hours; the hours past the end of FMI's forecast come back as `NaN`. SmartSymbol is the source symbol. Details in [sources.md](sources.md#fmi-finnish-meteorological-institute).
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
  | 400 | The query is invalid: missing, out-of-range or non-decimal coordinates, a source with no adapter yet (today only `fmi` has one) or an invalid time zone. |
  | 422 | The adapter throws `OutOfCoverageError`. |
  | 502 | The adapter throws `SourceUnavailableError`: the source is down, times out, or returns a response that can't be parsed. |
  | 500 | Anything else, which is a bug. |

- Error bodies are `{ error, source? }`: a short message such as "FMI doesn't cover this place" or "FMI isn't responding", with `source` set on 422 and 502. The 500 body says only "Something went wrong", with no details.

### Deployment interfaces

`app.ts` only uses these interfaces. Each entry point supplies its own implementations. The app factory is `createApp({ config, fetch, now? })`: each entry point passes the real `fetch` (the Worker wraps it so it isn't called unbound), and tests pass a fake `fetch` and pin `now`.

| Interface                              | Node (self-hosted) | Cloudflare                                         |
| -------------------------------------- | ------------------ | -------------------------------------------------- |
| `Cache` (get/put with expiry)          | SQLite table       | Cache API (`caches.default`)                       |
| `Store` (push subscriptions, after v1) | SQLite table       | KV                                                 |
| `Scheduler` (warning checks, after v1) | `node-cron`        | Cron Triggers                                      |
| Config / secrets                       | `.env`             | Worker vars and secrets                            |
| Static files                           | `serveStatic`      | Static assets, with `run_worker_first: ["/api/*"]` |

### Caching and source etiquette

- Coordinates are rounded to **4 decimal places** before fetching and before building the cache key (MET Norway rejects more precise coordinates).
- Cache entries live until their expiry: the source's `Expires` / `Cache-Control` time, capped at **one hour**. The cap exists because FMI sends 6 hours but regenerates the start of its forecast about hourly, see [sources.md](sources.md#fmi-finnish-meteorological-institute). Requests send `If-Modified-Since` where the source supports it.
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
- The shared daily calculation is tested on its own with hand-made hours: time zones far from UTC, the day the clocks change, ties, the 06:00–18:00 window, a partial last day and missing values.
- A benchmark parses the saved Helsinki full-forecast response from FMI and fails if the median parse time exceeds 5 ms.

## Known risks

1. **FMI XML on the Workers free plan:** converting the XML could exceed the 10 ms CPU limit per request. This doesn't affect self-hosting. Largely addressed: the `multipointcoverage` format is about 50 times smaller than `simple`, and a hand-written scanner took about 1 ms even on the large `simple` response, against about 39 ms for fast-xml-parser. The parser benchmark (median under 5 ms) guards it. It is a guide, not a Cloudflare measurement, because local `wrangler dev` doesn't enforce CPU limits. A real measurement on Cloudflare is done only if the operator decides to run the Cloudflare deployment. Options if it's ever too slow: request fewer fields, cache the converted result, or use the paid plan.
2. **SMHI** retired PMP3g on 2026-03-31. Use SNOW1g v1. Its older docs are out of date.
3. **Sources changing their terms or formats.** The saved-response tests catch format changes. Each source sits behind its own adapter so it can be replaced.
