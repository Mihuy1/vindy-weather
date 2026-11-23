# Architecture

> Status: **Agreed** (2026-11-23). Follows from [PRD.md](PRD.md). Hard-to-reverse choices are recorded in [adr/](adr/). Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Overview

```
                  ┌─────────────────────────── one server process ───────────────────────────┐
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
│   └── api/              Hono app
│       ├── src/app.ts        routes, runtime-agnostic, exports AppType
│       ├── src/node.ts       entry point: @hono/node-server + serveStatic + SQLite
│       └── src/worker.ts     entry point: Cloudflare Worker + static assets + Cache API/KV
├── packages/
│   └── core/             source adapters, common types, weather-condition mapping, coverage
├── docker-compose.yml
├── Dockerfile
└── docs/
```

## packages/core

Plain TypeScript with no runtime-specific APIs, so it runs on Node, Workers and in the browser.

```ts
export type SourceId = "fmi" | "smhi" | "metno" | "nws" | "openmeteo";

export interface SourceAdapter {
  id: SourceId;
  kind: "official" | "aggregator";
  covers(coordinates: Coordinates): boolean;
  fetchForecast(coordinates: Coordinates, ctx: FetchContext): Promise<Forecast>;
}

export interface Forecast {
  source: SourceId;
  coordinates: Coordinates; // { lat, lon }, rounded to 4 decimals
  current: HourlyPoint;
  hourly: HourlyPoint[]; // about 48 h
  daily: DailyPoint[]; // as many days as the source provides
  attribution: { text: string; url: string };
  fetchedAt: string;
  expiresAt: string; // from the source's cache headers
}
// HourlyPoint / DailyPoint: every field except time and condition is optional.
// A field is absent if the source doesn't provide it. Never estimate it (PRD principle 6).
```

- **Conditions:** each adapter converts its source symbols into a `Condition`, which the app draws with Meteocons. The source symbols are FMI WeatherSymbol3, MET Norway symbol_code, SMHI's symbol codes, NWS icon descriptions and WMO codes (Open-Meteo).
- **Defaults and coverage:** `defaultSource(country)` and `coveringSources(lat, lon)` drive the `/api/sources` route.
- **Warnings adapters:** each country's adapter returns warnings in one format, parsed from the source's CAP feed or API.
- **`FetchContext`** carries `fetch` and the User-Agent, built from the required `CONTACT` setting.

## Code names

How the glossary terms appear in code. The glossary stays free of implementation details, so this table is where terms are mapped to code.

| Glossary term | Code |
|---|---|
| Source | `SourceId`, `SourceAdapter` |
| Official source / Aggregator | `kind: "official" \| "aggregator"` |
| National source | `nationalSource(country)` |
| Default source | `defaultSource(place)` |
| Place / Current location | `Place`, `Place.isCurrentLocation` |
| Place source | `place.source` |
| Coordinates | `Coordinates { lat, lon }`, always rounded to 4 decimals |
| Coverage | `covers(coordinates)` |
| Forecast, current conditions, hourly/daily forecast | `Forecast`, `.current`, `.hourly`, `.daily` |
| Warning | `Warning`, `WarningAdapter` |
| Source symbol / Condition | `sourceSymbol`, `Condition` |
| Unit system | `UnitSystem` |
| Expiry | `expiresAt` |
| Radar map / frame / loop | `RadarMap`, `RadarFrame`, `RadarLoop` |
| Self-hosted / Cloudflare deployment | `apps/api/src/node.ts`, `apps/api/src/worker.ts` |

Other implementation terms:
- **Adapter:** the code for one source that fetches its data and converts it to the common format.
- **Common format:** the `Forecast` and `Warning` types that every adapter returns.
- **Runtime interfaces:** `Cache`, `Store` and `Scheduler`, which each deployment implements.
- **`CONTACT`:** the required operator setting used in the User-Agent header. An instance refuses to start without it.

## API (apps/api)

Hono, with requests validated by zod. The frontend calls it through Hono's typed client, `hc<AppType>`, so request and response types are shared with the server.

| Route                              | Purpose                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/forecast?source&lat&lon` | Forecast from the requested source, in the common format                       |
| `GET /api/sources?lat&lon`         | Sources that cover this point, plus its default source                     |
| `GET /api/warnings?lat&lon`        | Official warnings from the national service of the point's country         |
| `GET /api/search?q`                | Place search through Open-Meteo geocoding, results include each place's time zone |

**Every forecast, warnings and search request goes through the backend.** The browser never calls a weather source directly, except radar tiles after v1.

### Runtime interfaces

`app.ts` only uses these interfaces. Each entry point supplies its own implementations.

| Interface                              | Node (self-hosted) | Cloudflare                                         |
| -------------------------------------- | ------------------ | -------------------------------------------------- |
| `Cache` (get/put with expiry)          | SQLite table       | Cache API (`caches.default`)                       |
| `Store` (push subscriptions, after v1) | SQLite table       | KV                                                 |
| `Scheduler` (warning checks, after v1) | `node-cron`        | Cron Triggers                                      |
| Config / secrets                       | `.env`             | Worker vars and secrets                            |
| Static files                           | `serveStatic`      | Static assets, with `run_worker_first: ["/api/*"]` |

### Caching and source etiquette

- Coordinates are rounded to **4 decimal places** before fetching and before building the cache key (MET Norway rejects more precise coordinates).
- Cache entries live until the source's `Expires` / `Cache-Control` time. Requests send `If-Modified-Since` where the source supports it.
- Every outgoing request sends a User-Agent built from the **required `CONTACT` setting**, and the server refuses to start without it. The code never contains anyone's contact details.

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
- Each adapter is tested against **saved real responses** from its source, so a test fails if the source changes its format.
- Route tests run against `app.ts` with in-memory versions of the interfaces.

## Known risks

1. **FMI XML on the Workers free plan:** converting the XML may exceed the 10 ms CPU limit per request. This doesn't affect self-hosting. Measure it early. Options if it does: request fewer fields, cache the converted result, or use the paid plan.
2. **SMHI** retired PMP3g on 2026-03-31. Use SNOW1g v1. Its older docs are out of date.
3. **Sources changing their terms or formats.** The saved-response tests catch format changes. Each source sits behind its own adapter so it can be replaced.
