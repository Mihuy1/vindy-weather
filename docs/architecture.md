# Architecture

> Status: **Agreed** (2026-11-23). Follows from [PRD.md](PRD.md). Hard-to-reverse choices are recorded in [adr/](adr/). Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Overview

```
                  ┌────────────────────── one backend process (instance) ────────────────────┐
 Browser (PWA) ──▶│  Hono app                                                                │
  React + Vite    │   ├─ static files (built web app, falls back to index.html)              │
                  │   └─ /api/*  ──▶ packages/core adapters ──▶ FMI · SMHI · MET · NWS · DWD via Bright Sky · Met Éireann · MeteoAlarm · Open-Meteo
                  │                 └─ Cache (until the source's own expiry)                 │
                  └──────────────────────────────────────────────────────────────────────────┘
                  Runs as: Docker on the laptop (main)  |  Cloudflare Worker (alternative)

 Browser ──▶ FMI WMS / LibreWXR / OpenFreeMap (radar and basemap tiles loaded directly)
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
export type SourceId = "fmi" | "smhi" | "metno" | "nws" | "dwd" | "metie" | "openmeteo";

// What coverage is checked against: a place's country and coordinates.
export interface PlaceRef {
  country: string; // ISO 3166-1 alpha-2
  coordinates: Coordinates; // { lat, lon }
}

export interface SourceAdapter {
  id: SourceId;
  kind: "official" | "aggregator";
  attribution: Attribution; // { text, url }
  wrapper?: Wrapper; // { name, url }, for an official source reached through a wrapper (ADR 0004)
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
  intervals: ForecastInterval[]; // every forecast interval for the days in daily, from the current hour onward
  attribution: Attribution;
  fetchedAt: string;
  expiresAt: string;
}
// ForecastInterval: an HourlyPoint plus durationHours (1, 3, 6 or 12). time is the interval's start;
// precipitation is the total over the whole interval. current and hourly use one-hour intervals only.
// HourlyPoint: time and condition are required. isDaylight and every other field
// (temperature, feelsLike, dewPoint, wind, precipitation, precipitationMin, precipitationMax, precipitationChance,
// humidity, pressure, cloudCover) are optional.
// precipitationMin and precipitationMax are the precipitation range in mm for the forecast interval, set only by
// sources that give one (MET Norway, SMHI, Met Éireann).
// precipitationChance is the precipitation chance in percent for the forecast interval.
// DailyPoint: date and condition are required. temperatureMin/Max and precipitation are optional.
// A field is absent if the source doesn't provide it. Never estimate it (PRD principle 6).
```

- **Units and times:** metric only (°C, m/s, mm, hPa, %), and every time is a UTC ISO string. The app converts to the user's unit system and the place's time zone. The backend never converts.
- **Conditions:** one shared condition list, based on FMI's SmartSymbol codes and the Meteocons icon set and ordered from least to most severe: sky cover, then visibility obscurations (haze, fog, dust, smoke), then intensity, then type at the same intensity (rain < sleet < snow), with hail, ice and thunder on top. The order only breaks ties for the daily condition. It grows only when a source needs a condition it lacks. Each adapter converts its source symbols into a `Condition`. The source symbols are FMI SmartSymbol, MET Norway symbol_code, SMHI's symbol codes, NWS icon descriptions, Bright Sky's `icon` (DWD), Met Éireann's `<symbol>` codes and WMO codes (Open-Meteo). Every source symbol maps to exactly one condition. An unknown source symbol is a parsing failure, never a guess.
- **Daylight:** day and night are not separate conditions. Each hour carries a daylight flag (`isDaylight`), and the app picks the day or night Meteocons icon for the condition. Where a source marks night in its source symbol (FMI adds 100 to the code, MET Norway ends it with `_night`, Met Éireann uses `100+` / `Dark_` for night, Open-Meteo sends `is_day`), the adapter maps the symbol to the day condition and sets daylight from it. Where the source doesn't mark it (SMHI, NWS, DWD via Bright Sky, MET Norway symbols without a `_day`, `_night` or `_polartwilight` suffix such as `cloudy` or `rain`, and Met Éireann's base `1`–`50` codes, which its live `locationforecast` feed also sends at night), the adapter uses core's `isDaylight(coordinates, time)` (`packages/core/src/daylight.ts`): the sun's elevation from the standard NOAA solar-position formula at the middle of the hour (`time + 30 minutes`), with daylight above −0.833°. That's astronomy, not an estimate of the weather.
- **Source symbols without a matching condition:** each maps to the nearest condition that is still true. Every "…and thunder" variant (MET, SMHI 11 and 21, WMO 95–99) becomes `thundershowers`, because thunder outranks the precipitation type. A new condition is added only when no existing one is true (e.g. NWS `smoke`, `haze`, `dust`), at its place in the severity order. NWS's `hot`, `cold` and `wind_*` icons describe temperature or wind, so they map by their sky part. Each adapter's table is reviewed in its own PR.
- **Daily calculation:** `dailyFromHourly` calculates **every** source's daily forecast from its forecast intervals. A source's own daily values are never used, see [ADR 0008](adr/0008-forecast-intervals-and-calculated-daily-values.md). It groups intervals into days in the place's time zone and gives, for each day, the minimum and maximum temperature, the total precipitation and the daily condition: the most common condition between 06:00 and 18:00 local time, with ties going to the more severe one. An interval counts once for each of its hours inside that window, its precipitation total goes to the day it starts in, and minimum and maximum come from the intervals' values only. A partial day (the first, if the source lacks past hours, or the last) with no hours in that window uses all of its intervals instead. When the day's precipitation total, rounded to 0.1 mm, is 0.5 mm (`DAILY_PRECIPITATION_THRESHOLD_MM`) or more and at least one of the day's hours has a precipitation condition (drizzle through thundershowers), the daily condition switches to the most common precipitation condition across **all** of the day's hours, counted the same way and with ties going to the more severe one, see [ADR 0012](adr/0012-daily-condition-switches-to-precipitation-from-half-a-millimetre.md). Below 0.5 mm, or with no precipitation condition that day, the usual condition stays. The daily forecast has at most 10 days. These are calculations on the source's own numbers, not estimates (PRD principle 6). There is no published standard for a daily condition: Open-Meteo uses the most severe, FMI's website the source symbol at 15:00, NWS gives precipitation priority. "Most common" was chosen because "most severe" makes a mostly fine day look bad.
- **Coverage by place:** `covers(place)` takes the place's country and coordinates, not just coordinates, because some coverage follows countries rather than a shape on the map. If the source itself answers that it has no data for a point near the edge, the adapter still throws an out-of-coverage error.

  | Source | Covers |
  |---|---|
  | FMI | FI, SE, NO, DK, EE, LV, LT |
  | SMHI | FI, SE, NO, DK, EE, LV, LT (its real area is an irregular shape; edge points such as Svalbard get SMHI's 404) |
  | MET Norway | everywhere |
  | NWS | US, PR, VI, GU, AS, MP |
  | DWD via Bright Sky | DE |
  | Met Éireann | IE |
  | Open-Meteo | everywhere (the default source only in countries with no national source, ADR 0004) |
- **Defaults:** `defaultSource(country)` and `coveringSources(place)` drive the `/api/sources` route.
- **Errors:** adapters know nothing about HTTP status codes. They throw only two typed errors: `OutOfCoverageError` when the source doesn't cover the place, and `SourceUnavailableError` when the source is down, times out or returns a response that can't be parsed. Anything else they throw is a bug.
- **Warnings adapters:** one per country's government weather service (whether or not it is the national source, see [ADR 0004](adr/0004-source-policy.md)), each returning warnings in one common format, `Warning`: `{ id, replaces?, event, level, onset, ends?, issued, area, description?, instruction?, web }`, with UTC ISO times. `ends` is absent when the source issued the warning until further notice; such a warning stays active until the source drops or replaces it, and the app shows "Until further notice". `replaces` lists the ids of the warnings this one replaces (CAP `references` can name several). What an adapter returns is `SourceWarnings` (`{ source, warnings, fetchedAt, expiresAt }`), whose `SourceWarning`s add `polygons` (each a list of `[lat, lon]` pairs) for feed adapters and optional `translations` for sources that return multiple languages in one response. A `FeedWarningsAdapter` (`kind: "feed"`) has `fetchWarnings(ctx)`, a `PointWarningsAdapter` (`kind: "point"`) has `fetchWarnings(coordinates, ctx, language?)` and an optional `requestLanguage?(language)`. Two kinds, see [ADR 0013](adr/0013-warnings-national-feeds-cached-whole-point-filtered-in-core.md): **feed adapters** (FMI's CAP Atom feed `alerts.fmi.fi/cap/feed/atom_en-GB.xml`, SMHI's `ibww/api/version/1/warning.json`, Met Éireann's `warning_IRELAND.json`, MeteoAlarm's per-country Atom feed) parse the whole national feed, and core's point-in-polygon check picks the warnings whose area contains the place; **point adapters** (MET Norway MetAlerts 2.0 `current.json?lat&lon&lang={no|en}`, NWS `/alerts/active?point=`, Bright Sky `/alerts?lat&lon`) ask about the place's coordinates. Text is the source's own wording in the requested UI language when available, otherwise English, kept verbatim: SMHI's terms forbid changing it. `event` is the source's own event name (FMI `event`, SMHI `event.en`/`event.sv`, MET `eventAwarenessName`, NWS `event`, Bright Sky `event_en`, Met Éireann `headline`, MeteoAlarm `cap:event`). `description` is absent only for MeteoAlarm, whose Atom feed doesn't carry it ([ADR 0017](adr/0017-meteoalarm-warnings-from-atom-without-full-text.md)).
- **FMI warnings adapter:** the `en-GB` Atom feed, parsed by a hand-written scanner like the FMI forecast. Each entry holds a CAP alert with one `<info>` per language (`fi-FI`, `sv-FI`, `en-GB`); the adapter keeps each warning's language-dependent text (`event`, `description`, `instruction`, `area`, `web`) for Finnish and Swedish alongside the English default in the same `SourceWarning`. An alert becomes one warning per CAP `<area>` that has a polygon, with that area's `areaDesc` as `area` (a municipality, region or sea area), so the place gets the name of the area it is in. The level is the `color` parameter, and an unknown colour is a parsing failure. `issued` is the alert's `sent`, `onset` its `onset`, `ends` its `expires`. Sea-area alerts (an `eventCode` value starting with `sea`, such as `seaWind`) are dropped, because FMI's sea-area polygons reach over some coastal towns (see [sources.md](sources.md#warnings-probe-2026-11-26)). Alerts whose `status` isn't `Actual` are skipped, and a `Cancel` alert is dropped together with the alerts it references. Expiry is `fetchedAt + WARNINGS_MAX_AGE`; FMI's `no-cache` header is ignored.
- **SMHI warnings adapter:** the IBW `warning.json`, a list of warnings each with `warningAreas`. A warning area becomes one warning, with `id` the area's id, `event` the warning's `event.en`, the level from the area's `warningLevel.code` (`YELLOW`, `ORANGE`, `RED`; `MESSAGE` is dropped, an unknown code is a parsing failure), `onset` from `approximateStart`, `ends` from `approximateEnd` and `issued` from `published`. A warning area without `approximateEnd` (SMHI's "until further notice") has no `ends`. `area` is the area's English `areaName`, else its `affectedAreas` English names ("Uppsala County"). The English description sections become `description`, in SMHI's order and joined by blank lines, the `INCIDENT` text as it is and the others after their own English title ("What happens?: …"), the way SMHI's CAP feed writes them; the `AFFECT` ("What should I think about?") text becomes `instruction`. An area with no sections gets `eventDescription.en` as its description. The adapter keeps the Swedish (`sv`) text alongside English in the same `SourceWarning` (event, area, description sections or `eventDescription.sv`, instruction, and SMHI's Swedish warnings page). The GeoJSON `Polygon` or `MultiPolygon` becomes `polygons` with `[lon, lat]` turned into `[lat, lon]`; a polygon's holes are joined to its outer ring through its first point, so the even-odd point check leaves out places in a hole. Marine events (`WIND_SEA`, `ICE_ACCRETION`, `LOW_SEA_LEVEL`) are dropped like FMI's sea-area alerts; `HIGH_SEALEVEL` is about flooding on the coast and is kept. `web` is SMHI's English warnings page (or Swedish for `sv`). Expiry is `fetchedAt + WARNINGS_MAX_AGE`.
- **MET Norway warnings adapter:** a point adapter on MetAlerts 2.0 `current.json?lat&lon&lang={no|en}` (`lang=no` for `nb`, `lang=en` otherwise) with the rounded coordinates. `event` is `eventAwarenessName`, the level is `riskMatrixColor` (or the colour in `awareness_level`), and `onset` and `ends` are the feature's `when.interval` (a `null` end leaves `ends` absent, until further notice). Warnings whose `geographicDomain` is `marine` are dropped, since a point on the coast gets the coastal waters' gale warnings. The JSON has no issue time or `references`, so the adapter also fetches each remaining alert's CAP file (`current?cap=<id>`) for its `sent` (`issued`) and `references` (`replaces`). Alerts whose `status` isn't `Actual` are skipped, and a `Cancel` drops the alerts it references. Expiry is `warningsExpiry(fetchedAt, Expires)`: MET's `Expires` is a few minutes.
- **NWS warnings adapter:** a point adapter on `/alerts/active?point=lat,lon` with the rounded coordinates. `event`, `areaDesc` (`area`), `description`, `instruction` and `web` are taken as sent; `issued` is `sent`, `onset` is `onset` (or `effective`), `ends` is `ends` (or `expires` when NWS sends no end). `references` become `replaces`. Marine alerts, whose zones (`geocode.UGC`) are all marine zones (`ANZ…`, `PZZ…`, `GMZ…` and the other marine prefixes), are dropped, because a point on the water gets them. Alerts whose `status` isn't `Actual` or whose `severity` is `Unknown` are skipped, and a `Cancel` drops the alerts it references. Expiry is `warningsExpiry(fetchedAt, Expires)`, and NWS's `Expires` is only seconds away, so the cache mostly shares concurrent requests.
- **DWD warnings adapter (via Bright Sky):** a point adapter on `/alerts?lat&lon` with the rounded coordinates, for Germany. Text is the `_en` fields (`event_en`, `description_en`, `instruction_en`), kept verbatim; `area` is the returned `location.name`, the municipality. `issued` is `effective`, `onset` is `onset`, `ends` is `expires` (a `null` `expires` leaves `ends` absent). `id` is the CAP `alert_id`. Bright Sky sends no link per warning, so `web` is DWD's English warnings page. Alerts whose `status` isn't `actual` are skipped, and so are all-clear messages (`response_type: "allclear"`), which say a danger has passed. An unknown `severity` is a parsing failure. Bright Sky's 404 "Requested position is not covered by the DWD" means no warnings, not an error. It sends no cache headers, so expiry is `fetchedAt + WARNINGS_MAX_AGE`. The warning sheet adds DWD's source note "Source: Deutscher Wetterdienst", since the warning is shown unchanged. Facts in [sources.md](sources.md#bright-sky-wrapper-probe-2026-11-28).
- **Met Éireann warnings adapter:** a feed adapter on `https://www.met.ie/Open_Data/json/warning_IRELAND.json`, Met Éireann's documented land-warnings feed for Ireland (`IE`), whose warnings source is `metie`, named "Met Éireann" and badged "Official · Ireland" (no wrapper). The feed lists counties only, by FIPS code (`EI01`–`EI31`), so core bundles simplified polygons of Ireland's 26 counties from Tailte Éireann (*Counties – National Statutory Boundaries – 2019 – Generalised 20m*, CC BY 4.0) in `packages/core/src/metie/counties.ts`, keyed by FIPS code with each county's English name ([ADR 0015](adr/0015-bundled-official-boundary-polygons-for-geocode-warnings.md)). One warning per Met Éireann warning, with every listed county's polygons, so `warningsAt` matches the place as for any feed. `id` is `capId` (else `id`), `event` is `headline` (else `type`), the level is `level` in any case (`yellow`, `orange`, `red`; `green` is dropped and anything else is a parsing failure), `issued` is `updated` (else `issued`), `onset` is `onset` and `ends` is `expiry`. `area` is the counties' English names in Met Éireann's order, joined by ", " ("Cork, Kerry"), or "Ireland" when all 26 are listed. Sea-area codes (`EI8xx`) are ignored and a warning with only sea areas is dropped; any other unknown code is a parsing failure. Entries whose `status` isn't `Warning` (Met Éireann's `Advisory`), and potato blight notices (`type` or the `capId` suffix `Blight`, or `Advisory`), are skipped. `description` is Met Éireann's text with any HTML turned into plain text, every word kept: `<p>`, `<div>` and lists become blank-line paragraph breaks, `<br>` a line break, each `<li>` a line starting "• ", other tags are removed, entities are decoded and runs of whitespace collapse to one space. `web` is `https://www.met.ie/warnings`. Met Éireann's licence forbids changing a warning's times, area, description, severity, certainty, event or headline, so warnings are always in English, whatever the UI language. Its `Cache-Control: max-age=60` is shorter than `WARNINGS_MAX_AGE`, so expiry is `fetchedAt + WARNINGS_MAX_AGE`. The warning sheet adds Met Éireann's copyright line "Copyright Met Éireann · Source met.ie", without a modification note, because the warning is shown unchanged. The county polygons are regenerated with `pnpm --filter @vindy/core generate:ie-counties`, which downloads the 26 counties as GeoJSON from Tailte Éireann's ArcGIS FeatureServer (no key), keeps each county's outer rings, drops islands under 0.1 km² (keeping every county's largest ring), simplifies each ring with Douglas–Peucker at 100 m and stores the points as delta-encoded integers of 1e-4°, decoded on first use. The result is 220 polygons and about 23,000 points (about 160 KB of source); the raw dataset has about 150,000 points.
- **MeteoAlarm warnings adapter:** a feed adapter on MeteoAlarm's documented per-country Atom feed `feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-{country}` (requested with `Accept: */*`; it answers 406 to `application/atom+xml`), for every MeteoAlarm country whose weather service has no direct warnings feed in Vindy ([ADR 0017](adr/0017-meteoalarm-warnings-from-atom-without-full-text.md)). The undocumented per-country JSON and the CAP XML each entry links to are not read. Each MeteoAlarm country is one entry in `METEOALARM_COUNTRIES`: its ISO code, its feed slug (`estonia`, `france`, …), its issuing weather service with a link (the name the service uses for itself in English: Keskkonnaagentuur, Met Office, Météo-France, AEMET, MeteoSwiss, …) and, for feeds with polygons, its rule for which areas are land. Liechtenstein (`LI`), Monaco (`MC`), San Marino (`SM`) and Vatican City (`VA`) are entries that point at the Swiss, French and Italian feeds and services. Each country's warnings source is `meteoalarm-{country}` (`meteoalarm-ee`), named after the issuing service and badged "Official · *Country* via MeteoAlarm"; the four small states share their neighbour's cached feed. An entry is one warning area: `cap:identifier` is the id, `cap:event` the event, `cap:areaDesc` the area, `cap:sent` `issued`, `cap:onset` `onset`, `cap:expires` `ends`, and the entry's link for its area (`https://meteoalarm.org?geocode=…` or `?polygon=…`) is `web`. There is no description or instruction. The level is the colour word that starts the entry `<title>` ("Yellow Wind Warning issued for …"): Yellow, Orange or Red; Green is skipped and any other word is a parsing failure. `cap:severity` is not used, because Israel sends `Minor` on yellow warnings. Entries whose `cap:status` isn't `Actual` or whose `cap:message_type` is `Cancel` are skipped. The area is the entry's `cap:polygon` when it has one; otherwise its `cap:geocode` (`EMMA_ID`, `NUTS2`, `NUTS3`, `FIPS`, `CISORP`, `WARNCELLID`) is resolved to MeteoAlarm's region shapes bundled in core (aliases resolved to `EMMA_ID`). A code that isn't in the bundled shapes skips that area and is logged. Entries for the same warning and area (the Netherlands sends one with a geocode and one with a polygon) become one warning, preferring the polygon. Sea areas are dropped: geocode areas whose `EMMA_ID` is `XX8nn` (except Austria's `AT801`–`AT804`, districts on land), and for feeds with polygons the areas the country's rule calls sea (Estonia keeps areas whose `areaDesc` ends in " county"; Israel drops areas starting "Sea - "). Some feeds (Israel's) still list ended warnings, so `warningsAt` drops them by `ends`. MeteoAlarm's terms match SMHI's: on average under 5 minutes behind, never more than 10, the issuing service named, the time of issue shown, a link to www.meteoalarm.org and MeteoAlarm's delay notice (see [sources.md](sources.md#meteoalarm-eumetnet-probe-2026-11-28)). Expiry is `fetchedAt + WARNINGS_MAX_AGE`. The region shapes come from MeteoAlarm's `MeteoAlarm_Geocodes_*.json` and `MeteoAlarm_Geocodes-Aliases_*.csv` (https://gitlab.com/meteoalarm-pm-group/documents, same licence as the warnings), regenerated by hand with a generate script like Ireland's: land areas only (no `XX8nn` except `AT801`–`AT804`), only countries whose feeds send region codes, simplified with Douglas–Peucker at 100 m and stored like Ireland's counties. Adding a MeteoAlarm country is one entry plus a saved response.
- **Warning level:** every warning maps to yellow, orange or red. FMI, SMHI and MET give the colour directly. NWS maps `severity` Minor and Moderate to yellow, Severe to orange and Extreme to red. Bright Sky's `severity` is DWD's level: minor yellow, moderate orange, severe and extreme red. MeteoAlarm's level is the colour word in its Atom entry title. Met Éireann's `level` names the colour. SMHI's `MESSAGE` level (such as months-long water-shortage notices) is not a warning and is dropped.
- **Warnings in core:** `warningsAt(warnings, coordinates, now, language?)` keeps warnings whose area contains the point (feed adapters only: a warning with `polygons` needs one that contains the point, a warning without them already applies) and that haven't ended, drops a warning another one in the list replaces (CAP `references`), picks the requested UI language with an English fallback (`warningInLanguage`) before collapsing warnings with the same event, level and times into one (the latest issued), strips polygons and translations, and sorts active ones first, then by start time, with the higher level first on ties. A sea-area warning usually drops out on its own for a place on land; FMI's and SMHI's are dropped by their adapters because sea polygons are coarse at the coast.
- **`FetchContext`** carries `fetch`, the User-Agent (built from the required `CONTACT` setting) and the clock `now()`, so adapters never read the time themselves.

### Other adapters

Each one follows the FMI pattern: a pure parser, a thin fetch step, saved real responses and a `record-<source>.ts` script. Facts in [sources.md](sources.md).

- **MET Norway:** Locationforecast 2.0 `/complete`, without `altitude`. One-hour intervals for about 2.5 days, then 6-hour intervals. Feels-like comes from `apparent_air_temperature` when it's present (live responses have it, MET's docs don't). `_night` and `_polartwilight` mean no daylight, `_day` means daylight, and symbols without a suffix take daylight from `isDaylight`. The precipitation range comes from `precipitation_amount_min` and `precipitation_amount_max` in the same `next_1_hours` or `next_6_hours` block as `precipitation_amount`. Trailing entries with only `instant` values are dropped. Sends `If-Modified-Since`.
- **SMHI:** SNOW1g v1. Each `time` marks the **end** of its interval, so the adapter converts it to the start. Intervals run 1 h, then 3, 6 and 12 h. Precipitation is `precipitation_amount_mean`, and the precipitation range is `precipitation_amount_min` and `precipitation_amount_max`, kept as SMHI sends them even when the mean lies outside the range (SMHI often sends a mean of 0 with a range of 0.1–0.1). Cloud cover in oktas is converted to %. Daylight comes from `isDaylight`. Its 404 "out of bounds" becomes `OutOfCoverageError`.
- **Open-Meteo:** `past_hours=25&forecast_hours=264`, unix times, wind in m/s, the default `best_match` models. Not `forecast_days`, which is ignored once `past_hours` is set. Trailing `null` hours are dropped. It sends no cache headers, so the expiry is one hour.
- **DWD via Bright Sky:** `/sources?lat&lon` gives the nearest MOSMIX forecast source (`observation_type: "forecast"`) whose `last_record` is still ahead, since Bright Sky keeps forecast sources that stopped years ago. Its id is cached for 24 hours under `dwd:source:{lat},{lon}` through `FetchContext.lookupCache`, like NWS's `/points`. Then `/weather?source_id={id}&date&last_date&units=si`, from the current hour for 264 hours, returns forecast hours only, so current conditions are never station observations; records from any other source are dropped. Each record's values for the preceding hour (precipitation, wind, gusts) make its interval end at `timestamp`, so the adapter converts it to the start, like SMHI. The condition comes from `icon` (table in [sources.md](sources.md#bright-sky-wrapper-probe-2026-11-28)): no intensity, so `rain`, `sleet` and `snow` map to the moderate conditions; `wind` takes the sky from the record's `cloud_cover` with Bright Sky's thresholds (a missing cloud cover counts as 0, as Bright Sky counts it). An unknown icon is a parsing failure. Daylight comes from `isDaylight`. Temperature and dew point in K and pressure in Pa (`units=si`) are converted to °C and hPa. It sends no cache headers, so the expiry is one hour. Bright Sky's 404 "No sources match your criteria", or no running forecast source, becomes `OutOfCoverageError`. Germany only. Attribution credits DWD and Bright Sky.
- **Met Éireann:** `https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast?lat={lat}&long={lon}` (keyless XML, `long` not `lon`), parsed by a hand-written scanner like FMI (about 0.37 ms on Dublin's 105 KB response). About 9.6 days across 1-, 3- and 6-hour forecast intervals. Each instant (`from == to`) is paired with its preceding interval (`from < to`, where `interval.to === instant.from`), emitting a `ForecastInterval` starting at `interval.from` with `temperature`, `dewPoint`, `windSpeed`, `windDirection`, `windGust`, `humidity`, `pressure`, `cloudCover`, `precipitation`, `precipitationMin`, `precipitationMax` and `precipitationChance`. Source symbols are MET Norway's legacy `weather_symbol` codes (`1`–`15`, `20`–`34`, `40`–`50`) and their `100+` / `Dark_` night variants; `100+` / `Dark_` sets `isDaylight: false`, base codes fall back to `isDaylight(coordinates, time)` (since live responses send base codes at night too), and code `0` (`Error`) or unknown codes fail parsing. An empty `<product/>` (HTTP 200) becomes `OutOfCoverageError`. Sends no HTTP cache headers and `<model nextrun>` is ignored, so expiry is one hour. Ireland (`IE`) only; `GB` (including Northern Ireland) is unchanged. Attribution carries Met Éireann's compact modified-data line ("Copyright Met Éireann · Source met.ie · Modified from the original") linking to Met Éireann's Open Data page.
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
| `GET /api/warnings?country&lat&lon&lang` | Official warnings from the weather service of the place's country       |
| `GET /api/search?q&lang`           | Place search through Open-Meteo geocoding, results include each place's time zone |
| `GET /api/place?id&lang`           | A saved place's name in the UI language, through Open-Meteo geocoding      |
| `GET /api/reverse?lat&lon&lang`    | The current location's name and country, through Nominatim (OpenStreetMap) |
| `GET /api/radar?country`           | Radar source, available observed radar frames (last ~1 h), tile URL templates and attribution |

**Every forecast, warnings, search, reverse geocoding and radar metadata request goes through the backend.** The browser loads radar and basemap tiles directly from the radar source and OpenFreeMap ([ADR 0016](adr/0016-hybrid-radar-sources-and-direct-tile-loading.md)).

### Forecast route

- `source`, `lat`, `lon` and `tz` are all required. `tz` is the place's IANA time zone, which the app always knows: search returns it, and the browser provides it for the current location.
- The route validates the query, calls the adapter, then builds the forecast with `buildForecast(sourceForecast, timeZone, now)`: the current hour, the next 48 hours, the daily forecast from today (the whole local day) onward, and the forecast intervals that fall in those days from the current hour onward. It returns the forecast as JSON.
- The daily calculation runs **after** the cache (once there is one), so the cache stays keyed by source and coordinates only, whatever the place's time zone.
- Adapters throw typed errors, and only the route turns them into status codes:

  | Status | When |
  |---|---|
  | 400 | The query is invalid: missing, out-of-range or non-decimal coordinates, an unknown or unregistered source, or an invalid time zone. |
  | 422 | The adapter throws `OutOfCoverageError`. |
  | 502 | The adapter throws `SourceUnavailableError`: the source is down, times out, or returns a response that can't be parsed. |
  | 500 | Anything else, which is a bug. |

- Error bodies are `{ error, source? }`: a short message such as "FMI doesn't cover this place" or "FMI isn't responding", with `source` set on 422 and 502. The 500 body says only "Something went wrong", with no details.

### Warnings route

- `GET /api/warnings?country&lat&lon&lang`: all but `lang` required, validated like `/api/sources`. Warnings come in `lang` when the source has it, otherwise in English: FMI has fi, sv and en, SMHI sv and en, MET Norway Norwegian (`lang=no`, for `nb`) and en, and Met Éireann, MeteoAlarm, DWD and NWS are used in English. Area names stay as the source gives them. The country comes from the place, never from the coordinates, so a place near a border gets its own country's warnings.
- A country whose weather service has no warnings adapter (such as Russia) returns `{ warnings: [] }` with no source call. Each country's warnings source comes from `warningsSource(country)` in core: its national source by default, or a warnings-only source that isn't a forecast source (a MeteoAlarm entry).
- Otherwise returns `{ source, fetchedAt, warnings }`, where `fetchedAt` is when the backend got the data from the source. Adapters keep each warning's text in every language their source gives in one response, and the route picks the language, so the response shape doesn't change. Feed adapters cache the parsed national list under `warnings:{source}`, so each MeteoAlarm country's feed is cached on its own (`warnings:meteoalarm-ee`) and Met Éireann's under `warnings:metie`. Point adapters cache under `warnings:{source}:{lat},{lon}` with 4-decimal coordinates, except MET Norway, which answers in one language per request and so caches under `warnings:metno:{lang}:{lat},{lon}` (`no` or `en`). Both expire at `fetchedAt + WARNINGS_MAX_AGE` (10 minutes, in milliseconds, one constant in core), never later, whatever the source's headers say, and earlier when the source's own expiry is earlier (`warningsExpiry(fetchedAt, upstreamExpiresAt?)`). Expired entries are not kept for revalidation, the in-flight deduplication of the other routes applies, and an expired entry is never served.
- Errors map as in the forecast route: `SourceUnavailableError` is 502 with `source` set.

### Sources route

- `GET /api/sources?country&lat&lon`: `country` (a two-letter ISO 3166-1 alpha-2 country code, case-insensitive), `lat` and `lon` are all required. Invalid queries return HTTP 400 with `{ error }`.
- Returns `{ defaultSource, sources }`: `defaultSource` is the place's default source from `defaultSource(country)`, and `sources` is every registered adapter whose `covers(place)` is true, each with `{ id, name, kind, attribution, wrapper? }`. `wrapper` (`{ name, url }`) is present only for a source reached through a wrapper.
- With all v1 adapters registered, `defaultSource` is always one of the returned covering sources.

### Search route

- `GET /api/search?q&lang`: required `q` query parameter and optional `lang`, normalized by trimming leading and trailing whitespace and collapsing internal whitespace runs. Missing, blank, or over-100-character queries return HTTP 400 with `{ error }`.
- Normalized 1-character queries return HTTP 200 `{ results: [], attribution }` immediately without calling Open-Meteo or writing to the cache.
- Longer queries call Open-Meteo geocoding (`count=10`, `language` from `lang`, with `no` for `nb` because GeoNames mostly tags Norwegian names `no`, and `format=json`) through the backend `Cache` under `search:{lang}:{lowercased normalized q}`, with expiry set to `min(upstream max-age, 24 hours)` (defaulting to 24 hours when absent or invalid), no post-expiry retention, caching of empty result sets, and in-flight request deduplication. Expired entries are never served when Open-Meteo fails.
- Returns `{ results, attribution }` where each result has `{ id, name, region?, country, countryName?, coordinates, timeZone }` with coordinates rounded to 4 decimal places. Entries missing a valid two-letter `country_code`, a valid IANA time zone, or finite coordinates are dropped; all GeoNames feature types and upstream ordering are preserved. The route does not include `defaultSource` or covering sources.
- Error mapping matches the forecast route: `SourceUnavailableError` returns HTTP 502 `{ error: "Open-Meteo isn't responding", source: "openmeteo" }`, and upstream HTTP 400 or unexpected errors return HTTP 500 `{ error: "Something went wrong" }`.

### Place route

- `GET /api/place?id&lang`: required positive 32-bit integer `id` (the Open-Meteo / GeoNames place id) and optional `lang`. Invalid queries return HTTP 400 with `{ error }`.
- Calls Open-Meteo geocoding get-by-id (`/v1/get?id&language`, sending `no` for `nb`, as for search) through the backend `Cache` under `place:{lang}:{id}`, with expiry set to `min(upstream max-age, 24 hours)` (defaulting to 24 hours when absent or invalid), no post-expiry retention, and in-flight request deduplication. Expired entries are never served when Open-Meteo fails.
- Returns `{ id, name, region?, country, countryName?, coordinates, timeZone, attribution }`. When Open-Meteo answers HTTP 400 with `"Location ID not found."`, the route returns HTTP 404 `{ error: "Place not found" }` and caches that answer too.
- Error mapping matches the search route: `SourceUnavailableError` returns HTTP 502 `{ error: "Open-Meteo isn't responding", source: "openmeteo" }`, and any other upstream HTTP 400 or unexpected error returns HTTP 500 `{ error: "Something went wrong" }`.

### Reverse route

Gives the current location its name and country. Open-Meteo's geocoding can't do this (it only searches by name). See [ADR 0011](adr/0011-nominatim-for-current-location.md).

- `GET /api/reverse?lat&lon&lang`: `lat` and `lon` required, `lang` optional, invalid queries return HTTP 400 with `{ error }`.
- Coordinates are rounded to **2 decimal places** (about 1 km) before the request and the cache key `reverse:{lang}:{lat},{lon}`. A town name doesn't need more precision, and the user's exact position never leaves the instance.
- Calls Nominatim `/reverse` with `format=jsonv2`, `zoom=10` (city level), `layer=address` and `accept-language` set to a list that falls back to English: `fi,en`, `sv,en`, `nb,no,en` or `en`. Without the fallback a missing name comes back in the place's local language. Goes through the backend `Cache` with a **30-day** expiry, with in-flight request deduplication, and sends the usual `CONTACT` User-Agent. This keeps the instance well under Nominatim's policy of at most 1 request per second, user-triggered only.
- Returns `{ name, region?, country, attribution }`. `name` is the first of `address.city`, `town`, `village`, `municipality`, then `name`. `country` is `address.country_code` uppercased. `attribution` is "© OpenStreetMap contributors" linking to https://www.openstreetmap.org/copyright.
- A response with no `country_code` (the open sea) or Nominatim's "Unable to geocode" returns HTTP 422 `{ error: "No place found here" }`, and that answer is cached too. Nominatim being down, timing out or sending something unparseable returns 502 `{ error: "Nominatim isn't responding" }` with no `source` field, because Nominatim isn't a weather source. Anything else is 500, as in the other routes.
- The **`NOMINATIM_URL`** setting defaults to the public server. An operator can point it at their own Nominatim, or set it empty to turn the route off, which the OSMF policy requires to be possible without a software update. Turned off, it returns HTTP 404 `{ error }`, and the app then tells the user that current location isn't available on this instance and doesn't add one.
- The current location's time zone is the device's (`Intl.DateTimeFormat().resolvedOptions().timeZone`). Nominatim returns none, and the device is physically at that location.

### Radar route

- `GET /api/radar?country`: `country` (two-letter ISO 3166-1 alpha-2, case-insensitive) required; invalid queries return HTTP 400 with `{ error }`.
- Picks the place's **radar source** via `radarSource(country)` in `packages/core`: `fmi` for `FI`, `librewxr` everywhere else ([ADR 0016](adr/0016-hybrid-radar-sources-and-direct-tile-loading.md)).
- Fetches and parses the source's available observed **radar frames** for about the last hour (`RadarAdapter` in `packages/core`, tested against saved real responses):
  - **FMI:** `openwms.fmi.fi/geoserver/Radar/wms?service=WMS&version=1.3.0&request=GetCapabilities` (or layer-scoped capabilities), reading the `TIME` dimension for `Radar:suomi_rr_eureffin` (5-minute steps) and building `{bbox-epsg-3857}` WMS `GetMap` tile URL templates.
  - **LibreWXR:** `https://api.librewxr.net/public/weather-maps.json`, reading `radar.past` (10-minute steps, ignoring `nowcast`) and building XYZ tile URL templates with Universal Blue (`id: 2`).
- Cached in the backend `Cache` under `radar:{source}` with a **5-minute** expiry (`RADAR_MAX_AGE`) and in-flight deduplication; expired entries are never served.
- Returns `{ source, frames: [{ time, urlTemplate }], tileSize, attribution, fetchedAt, expiresAt }`. `SourceUnavailableError` maps to HTTP 502 with `{ error, source }`, matching the forecast and warnings routes.

### Deployment interfaces

`app.ts` only uses these interfaces. Each entry point supplies its own implementations. The app factory is `createApp({ config, fetch, cache?, now?, adapters? })`: each entry point passes the real `fetch` (the Worker wraps it so it isn't called unbound) and its cache implementation, and tests pass a fake `fetch`, an in-memory cache, a pinned `now`, and custom source adapters when needed.

| Interface                              | Node (self-hosted) | Cloudflare                                         |
| -------------------------------------- | ------------------ | -------------------------------------------------- |
| `Cache` (get/put with expiry)          | SQLite table (`node:sqlite`) | Cache API (`caches.default`); KV fallback if `workers.dev` does not cache |
| `Store` (push subscriptions, after v1) | SQLite table       | KV                                                 |
| `Scheduler` (warning push checks, after v1) | `node-cron`   | Cron Triggers                                      |
| Config / secrets                       | `.env`             | Worker vars and secrets                            |
| Static files                           | `serveStatic`      | Static assets, with `run_worker_first: ["/api/*"]` |

### Caching and source etiquette

- Coordinates are rounded to **4 decimal places** before fetching and before building the cache key (MET Norway rejects more precise coordinates).
- Cache entries live until their expiry: the source's `Expires` / `Cache-Control` time, capped at **one hour**. The cap exists because FMI sends 6 hours but regenerates the start of its forecast about hourly, see [sources.md](sources.md#fmi-finnish-meteorological-institute).
- The cache wraps `fetchForecast` in the route, keyed by `FORECAST_CACHE_VERSION`, source and rounded coordinates (`v{version}:{source}:{lat},{lon}`), and stores the `SourceForecast`. Bumping `FORECAST_CACHE_VERSION` when an adapter or `SourceForecast` changes bypasses older entries immediately (including `If-Modified-Since` revalidation) so updated data shows up without waiting for expiry. For adapters that need a secondary lookup (NWS's 24-hour `/points` grid cell URL, Bright Sky's 24-hour forecast source id), `app.ts` exposes a minimal `LookupCache` (`get`/`put` of strings with expiry) on `FetchContext` backed by the same `Cache` under a distinct key prefix (`nws:point:{lat},{lon}`, `dwd:source:{lat},{lon}`), so it works identically on memory, SQLite, and Cloudflare without coupling adapters to the forecast cache wrapper. The daily calculation runs after the forecast cache.
- An expired entry is kept for 24 hours so MET Norway and NWS can be asked "changed since?" (`If-Modified-Since`). On a 304 the stored forecast gets a new expiry. An expired entry is never served: a failing source still gets 502. Requests for an entry already being fetched wait for that fetch. See [ADR 0009](adr/0009-cache-keeps-expired-entries-but-never-serves-them.md).
- Every outgoing request sends a User-Agent built from the **required `CONTACT` setting**, and the backend refuses to start without it. The code never contains anyone's contact details.

## Web app (apps/web)

- React + Vite + TypeScript, installable and offline-capable through vite-plugin-pwa.
- **A new build reaches open pages by itself.** The service worker takes over as soon as it is installed and the page reloads onto the new build. The app checks for a new build when it starts and when it comes back to the foreground, so a deploy never needs a second manual reload or clearing site data.
- Places (each with its place source), the settings and cached forecasts are kept in browser storage (IndexedDB, through `idb-keyval`). No accounts.

### State and refreshing

- **No `useEffect` or `useLayoutEffect`.** An ESLint rule bans them in `apps/web`. React's own guidance is that Effects are only for synchronising with an external system, and that data fetching belongs in a client-side cache such as TanStack Query. Every case here has a better tool: a cache for server data, `useSyncExternalStore` for browser state, event handlers for user actions, module-level code for one-time startup.
- **Forecasts use TanStack Query**, persisted to IndexedDB with its persister, so a cached forecast survives a restart and shows offline. The query key is source, rounded coordinates and time zone. Its `staleTime` comes from the forecast's own `expiresAt`, which gives the refresh rule directly: a refetch when the app comes back to the foreground (window focus) or a place page is shown (mount), but only after the expiry, and `refetch()` for pull-to-refresh. No refetch interval, so nothing refreshes in the background. Offline, fetches pause and the persisted forecast stays on screen with "updated X ago" from `fetchedAt`. A failed refresh keeps the old forecast and shows the error next to it.
- **Warnings use TanStack Query**, keyed by country, rounded coordinates and UI language, with `staleTime` running out at `fetchedAt + WARNINGS_MAX_AGE`. They refresh on the same triggers as the forecast (place page shown, app back in the foreground, pull-to-refresh), in parallel with it but on their own expiry. They are not persisted, so offline or after a failed fetch with nothing fresh, the page shows "Warnings unavailable" rather than out-of-date warnings. Ended warnings are filtered out again at render time.
- Place search, `/api/place`, `/api/reverse` and `/api/sources` also go through TanStack Query, without persistence.
- **Places and settings** are not server data. They live in a small plain-TypeScript store backed by IndexedDB, loaded at module level before the first render and read with `useSyncExternalStore`. Changes go through the store's functions from event handlers. The store returns the same snapshot object until something changes.

### Translation and formatting

- **i18next with react-i18next**, keys type-checked against the English file. The UI languages are English (`en`), Finnish (`fi`), Swedish (`sv`) and Norwegian Bokmål (`nb`), one JSON file each, all loaded with the app. Every file has exactly the English keys, `{{placeholders}}` and plural keys: the typecheck enforces the keys, and one test checks placeholders and plurals. Wording rules and sources: [translations.md](translations.md).
- **Choosing the UI language:** the Language setting (Automatic, English, Suomi, Svenska, Norsk bokmål) is saved per device in the places and settings store, unset meaning Automatic. Automatic goes through the browser's whole preferred-language list and takes the first whose base language is supported (`nb`, `no` and `nn` all give Bokmål), or English if none is. Changing it re-renders at once, without a reload, and updates `<html lang>`. The manifest stays English.
- **Text from sources follows the UI language** ([ADR 0014](adr/0014-warnings-and-place-names-follow-the-ui-language.md)): `/api/warnings`, `/api/search`, `/api/place` and `/api/reverse` take `lang` (`en`, `fi`, `sv` or `nb`; missing means `en`, anything else is HTTP 400), and the web app sends it and puts it in those queries' keys, so a language change fetches again. Warnings fall back to English when the source lacks the language. Shown saved places with an Open-Meteo id look up their name through `/api/place` (cached in TanStack Query per id and UI language with `staleTime: Infinity`), showing the saved name as the fallback while loading, offline, on error or when not found, without overwriting the stored name. Shown current locations look up their name through `/api/reverse` in the UI language when the language changes, as well as when they move. Places without an Open-Meteo id that are not the current location keep their saved name. Country names always come from `Intl.DisplayNames` in the UI language, never from a source's text.
- **Formatting locale:** the UI language plus the browser's region, such as `en-FI`, so a Finnish browser gets English words with a 24-hour clock and day-first dates. Without a region, just the UI language.
- Every number, unit, date and time goes through `Intl`, in the place's time zone. `Intl` has no unit for hPa or inHg, so those two come from translation strings.

### Units

- Values stay metric everywhere in the app: in IndexedDB, in state and in props. One formatting module converts at display time and rounds after converting, never before. Switching units re-renders without refetching.
- **Unit system:** metric is °C, mm and hPa. Imperial is °F, in and inHg. The default is imperial when the browser's region is US, PR, VI, GU, AS, MP, LR or MM, and metric otherwise, including when there's no region.
- **Wind speed unit:** m/s, km/h or mph. It follows the unit system's default until the user picks one, then stays independent. The default is mph for imperial, m/s for regions FI, SE, NO, DK, IS, EE, LV and LT, mph for GB, and km/h everywhere else.

### Screens

Layout and behaviour follow [mockups/app.html](mockups/app.html) (its icons are stand-ins for Meteocons).

- **Place pages:** one per place, swiped between. The current location is always first, then saved places in the user's order. The app opens on the place viewed last. Each page: a header with the name, the source badge ("Official · *Country*", "Official · *Country* via *Wrapper*" or "Aggregator") and "updated X ago", then current conditions, the warnings, the hourly strip, the daily forecast and the attribution footer (the source's attribution, plus the wrapper's link for a source reached through one).
- **Warnings** follow [mockups/warnings.html](mockups/warnings.html). One strip per warning under current conditions, coloured by warning level, showing the event and when it applies ("Now – Fri 06:00" when active) in the place's time zone. The level is in each strip's accessible name ("Orange warning: Wind"). At most two strips, then "+N more warnings", which expands the rest inline. No warnings means nothing is shown. Tapping a strip opens a sheet: level, event, times, area, "What to expect" (description), "What to do" (instruction, when sent), "Issued *time* · checked *X* ago", the source badge and a link to the source's warnings page. SMHI warnings add SMHI's required notice: "Times may differ from smhi.se. For real-time warnings, see smhi.se." DWD warnings add DWD's source note: "Source: Deutscher Wetterdienst". MeteoAlarm warnings have no "What to expect" or "What to do"; their link reads "Full warning on MeteoAlarm" and opens the warning's area on www.meteoalarm.org. They name the issuing service (such as Keskkonnaagentuur) with the "Official · *Country* via MeteoAlarm" badge and add MeteoAlarm's required notice, whose www.meteoalarm.org is a link: "Time delays between this website and the www.meteoalarm.org website are possible. For the most up-to-date awareness information as published by the participating National Meteorological and Hydrological Services, please refer to www.meteoalarm.org." Met Éireann warnings add Met Éireann's copyright line, "Copyright Met Éireann · Source met.ie", with the "Official · Ireland" badge, and the link goes to https://www.met.ie/warnings. When warnings can't be loaded or the app is offline: one quiet line, "Warnings unavailable · *source*". The settings places list shows a pill in the highest level's colour naming the first warning's event ("Wind", "Wind +2"). The attribution footer adds the warnings source when it differs from the place source.
- **Yellow, orange and red belong to warnings.** Source and network errors use neutral grey, so they never look like a weather warning.
- **Settings:** search to add a place, the places list (the current location fixed first, saved places drag to reorder), units, language and about (sources and attributions). The Attributions screen lists every source, warnings source and service with its credit links, and any disclaimer its licence requires as plain text: Met Éireann's no-liability disclaimer, and for the bundled Tailte Éireann county boundaries (credited as simplified from the original) Tailte Éireann's generalised-boundary disclaimer. Tapping a place opens its source picker, which lists only covering sources with their badges, and a remove button. The settings list itself shows the source as plain text, without the badge.
- **Swiping** uses native CSS scroll-snap, with no library: one horizontal row of pages that the browser snaps to page edges, each page scrolling vertically on its own. The page on screen is tracked with `IntersectionObserver`, set up in a ref callback, and arrow keys move between pages. If testing on an iPhone shows lost momentum or vertical scrolling fighting the swipe, only this pager component switches to Embla Carousel.
- **Back gesture:** opening settings or a place's source picker adds a browser history entry, so the phone's back gesture closes it instead of leaving the app. No router.
- **Larger screens** (after v1, [mockups/desktop.html](mockups/desktop.html)): from a window width of about 1024px, decided by a media query on the window, the place pager is replaced by place navigation: place tabs (default) or the place sidebar, a setting stored with the other settings and shown only at that width. One place shows at a time in a centred column of at most about 1040px. ← → (↑ ↓ in the sidebar) switch places, and tabs and sidebar rows drag to reorder using settings' native drag and drop. The hourly strip becomes a 48-hour chart with a readout of one hour on hover, tap or keyboard focus, and the daily rows expand to show their forecast intervals. The components still size to their container, so the phone layout is unchanged below that width.
  - The width is read in one place, `viewport.ts`: `matchMedia("(min-width: 1024px)")` through `useSyncExternalStore`. The app shell renders the place pager below it and the larger-screen shell at or above it, and both open on `lastViewedPlaceId`, so resizing keeps the place.
  - Place tabs are an ARIA tab list. Each tab's accessible name gives the place ("Current location, *name*" for the current location), the condition, the temperature and, when the place has warnings, its highest warning level ("Orange warning"), which shows as a dot in that level's colour. The tab row scrolls sideways with ‹ › buttons and faded edges when it overflows, keeping the active tab scrolled into view.
  - The place sidebar (272px wide) lists every place down the left with its name, "Current location" or the source name, its condition icon, temperature and the same warning pill as settings. In light mode its background (`#dde2e9`) contrasts with white cloud icons. "Place navigation" ("Place tabs" / "Place sidebar") is stored in storage version 3 and shown in settings only at the larger width.
  - Both place tabs and the place sidebar observe each place's forecast and warnings queries with the same options as the place page, so every place refreshes on the same triggers as the pager's pages do on the phone, and no more. Before a place has a forecast, its icon and temperature are left out. Both share settings' native drag-and-drop hook through `movePlace`, keeping the current location first. Clicking a tab or row also focuses it, so arrow-key switching works in Safari and Firefox on macOS, which don't focus buttons on click.
  - "＋ Add place" opens an "Add place" screen (place search and "Use my location") and "Settings" opens settings, both in the main area under the tabs or beside the sidebar and pushed onto history like settings on the phone, so back closes them. Choosing a place while one is open closes it.
  - The 48-hour chart replaces the hourly strip at this width: inline SVG sized to its container with `ResizeObserver`, showing condition icons every 2 hours, a cold-to-warm temperature line labelled every 3 hours, precipitation bars through the shared precipitation rule (opacity by chance, labelled from 0.5 mm), wind with gusts every 3 hours and day boundaries with the weekday. Hover, tap or keyboard focus selects one hour and renders its readout in a polite live region, leaving out absent values.
  - Daily rows become buttons with `aria-expanded` at this width, expanding inline to show that local day's forecast intervals from `Forecast.intervals` (from the current hour onward, filtered against the current clock so cached forecasts drop intervals that have ended) grouped by duration ("Hourly", "Every 3 hours", "Every 6 hours", "Every 12 hours"). Open days stay local to the component and reset when the place changes. Persisted cached forecasts stored before `intervals` was added stay non-expandable until refreshed.
  - At this width current conditions sit in one row (icon, temperature and text, then the tiles) from a container width of 720px, and the warning sheet is a centred dialog at most 480px wide instead of a bottom sheet.
- **First run:** with no places, an empty state with the search box and "Use my location". Location permission is asked for only when that button is tapped.

### Display rules

- **Absent fields take no space.** A value the source doesn't provide is not rendered at all (never `visibility: hidden` or a "—"), and the layout closes up around it. The current-conditions tiles wrap two to a row, and an odd last tile spans the full width.
- **Precipitation only when some is expected.** One shared rule in the formatting module decides what is shown. A precipitation chance under 10% (after rounding) hides that forecast interval's precipitation entirely, even its amount; when the interval's condition is not a precipitation condition (`clear` through `smoke`), the cutoff is 30% instead. A shown chance of 50% or more is marked high. An amount is shown when it doesn't round to zero (at least 0.1 mm or 0.01 in), with or without a chance from the source. When a forecast interval has both `precipitationMin` and `precipitationMax` (MET Norway, SMHI and Met Éireann), the precipitation range is shown in place of the amount, even when the amount lies outside it: each end with one decimal (two for inches), an end of zero written `0` (`0–0.2`), one number when both ends round equal, and nothing when the high end rounds to zero. Otherwise the single amount is shown. The daily rows have no chance, so they show the daily total whenever it doesn't round to zero, including hours hidden in the hourly forecast. Each daily amount gets an amount level from its millimetres, before any imperial conversion: muted under 0.5 mm, light from 0.5 to under 1 mm, moderate from 1 to under 5 mm and heavy from 5 mm. The 0.5 mm step is core's `DAILY_PRECIPITATION_THRESHOLD_MM`, the same threshold that switches the daily condition to a precipitation condition ([ADR 0012](adr/0012-daily-condition-switches-to-precipitation-from-half-a-millimetre.md)), so a precipitation icon never sits next to a muted amount. The 1 and 5 mm steps live in the web app's daily forecast. The level is a `data-amount-level` attribute on the amount, and the stylesheet steps colour and weight off it: muted text at regular weight, then bluer theme tokens at medium, semibold and bold weight, more saturated in dark mode. Rain, sleet and snow share the scale, the amount's accessible text doesn't change, and the hourly forecast and current conditions are unaffected.
- **Hourly forecast precipitation.** Each hour shows its precipitation chance above its amount: the chance in the muted colour, or bold in the accent colour when high, and the amount or precipitation range in the accent colour without a unit, the range joined by an en dash with no spaces (`0.2–0.6`). If any of the 48 hours shows a chance, every hour reserves the chance line, and the same goes for the amount line, so the columns stay aligned. The card heading shows "Precipitation · mm" ("· in" for imperial) on the right when any hour shows an amount or range, just "Precipitation" when hours show only a chance (NWS), and nothing when no hour shows precipitation. Each hour's accessible label gives the chance first, then the amount or precipitation range with the unit written out, such as "80% chance, 0.3 millimetres" or "80% chance, 0.1 to 0.3 millimetres". An hour with nothing shown has no precipitation label.
- **Current conditions precipitation.** The precipitation tile follows the same shared rule as the hourly forecast, so it always agrees with the "Now" hour. Its value is the amount or precipitation range with its unit (`0.6 mm`, `0.1–0.9 mm`), and "X% chance" sits underneath in the tile's secondary line, like the wind tile's gusts. With no amount but a shown precipitation chance (NWS), the chance alone is the value. The tile is left out when the chance is below the cutoff or there is nothing to show.
- The hourly strip's heading names the place's time zone ("New York time") when it differs from the device's.
- Icons are static Meteocons SVGs, bundled for offline use, with the day or night version picked by daylight. Their artwork fills the canvas unevenly (a full sun against a small fog patch), so each icon is scaled and centred from its measured artwork bounds to look about the same size as the others, never past the edge of its box.

### Current location

- Added once, through "Use my location". Its name and country come from `/api/reverse`, its time zone from the device.
- When its forecast refreshes (only after expiry, like every place), the app reads the device's position again, and updates the stored coordinates and country through `/api/reverse` only if the coordinates rounded to 2 decimals have changed. When the UI language changes without moving, the shown name updates through `/api/reverse` for the new language while keeping the stored name as fallback.
- If that lookup finds a new country, a place source the user never picked follows the new country's default source. A picked one (the place remembers `sourcePicked`) is kept if it still covers the new position, otherwise the place falls back to the new default. Its name is credited to OpenStreetMap wherever it appears.

### Adding places and location permission

- Adding a place that's already saved (same Open-Meteo place id) jumps to it instead of adding a copy. A saved place near the current location is still a separate place.
- If the user denies location permission, nothing is added and a short message explains how to allow it. If permission is revoked later, the current location page stays and shows "Location access is off" with a remove button, in place of the forecast.

### Errors and removal

- A failed refresh with a cached forecast keeps the forecast on screen with a short error line ("Couldn't refresh: FMI isn't responding").
- A failed first fetch, with nothing cached, shows the error, a retry button and a "Change source" shortcut to the source picker.
- Removing a place deletes its cached forecast at the same time. Cached forecasts exist only for places in the list.

### Storage versions

- **Places and settings** are stored with a version number. On load, a migration function brings older versions up to date, so a later change to the place shape (warnings, for example) doesn't break saved lists.
- **Cached forecasts** are disposable and use manual version-based invalidation instead of migrations:
  - In the web app, `FORECAST_CACHE_VERSION` is passed as TanStack Query's persister `buster`. Bumping it when the `Forecast` shape or `buildForecast` output changes discards the persisted `"query-cache"` on load and fetches fresh forecasts immediately instead of waiting for expiry.
  - In the backend, `FORECAST_CACHE_VERSION` prefixes the forecast cache key (`v{version}:{source}:{lat},{lon}`). Bumping it when an adapter or `SourceForecast` shape changes bypasses older entries (including `If-Modified-Since` revalidation) across SQLite, Cloudflare Cache API and memory caches, letting older rows expire naturally.

### Accessibility and larger screens

- Every icon has a translated text label (the condition name), and wind arrows say the direction in words ("from southwest"). Text meets WCAG AA contrast in light and dark. Places can be reordered with move up and down buttons as well as by dragging. Everything works with the keyboard.
- The app is laid out for phones, with its own layout for larger screens (PRD §6). To make that possible, each screen's parts (place header, current conditions, hourly strip, daily forecast, places list, settings) are self-contained components that size to their container, not to the viewport, using container queries rather than media queries. They don't know which screen holds them, so the larger-screen layout puts the places list beside the forecast without rewriting them.

### Radar map

- Lazy-loaded **MapLibre GL JS** (`React.lazy` / dynamic `import()`) with **OpenFreeMap** muted light and dark vector styles following the system theme. MapLibre and the loop playback controller attach via a ref callback (no `useEffect`).
- **Radar metadata** uses TanStack Query keyed by `radarSource(place.country)`, with `staleTime` from `expiresAt` (`RADAR_MAX_AGE`, 5 minutes), refreshed on the same triggers as forecasts and warnings (open, foreground, pull-to-refresh) with no background polling and **no offline persistence**.
- **Compact card** sits at the bottom of the place page (below the daily forecast, above the attribution footer) as a self-contained component so it can be moved easily. Pan and zoom are locked so it never fights phone scrolling or horizontal place-swiping; it shows the latest frame static with a Play/Pause button, local frame timestamp, compact credit (`FMI · OpenStreetMap` — with FMI localised per [translations.md](translations.md) — or `LibreWXR · OpenStreetMap`), and an Expand button (tapping the map also expands).
- **Memory:** the compact card starts its map only once it scrolls within a quarter viewport of view and releases it when scrolled away, and loads only the shown radar frame until Play or Expand. The compact map is released while the fullscreen radar map is open. Maps cap the pixel ratio at 2, keep one zoom level of tile cache and hold the last loaded frame instead of flashing blank while the next frame loads.
- **Fullscreen radar map** opens as a full-viewport overlay pushed onto browser history (`navigation.ts`, so phone back and `Esc` close it). Autoplays the radar loop by preloading the frames as MapLibre raster layers and toggling `raster-opacity`, with full pan/zoom, Play/Pause, radar loop scrubber with local frame time, re-centre button, close button, compact Light → Heavy intensity legend, and attribution.
- **Offline or error:** shows a quiet "Radar unavailable" line rather than stale rain or silent failover to another radar source. Full credits for LibreWXR (CC BY 4.0 and underlying radar networks) and OpenFreeMap live on the Attributions screen.

### Other
- Browsers: iOS Safari 16.4 or later, plus current Chrome, Edge and Firefox.

## Deployment

- **Main: the self-hosted deployment.** `docker compose up` runs one container, with a mounted folder holding the SQLite file. It restarts automatically. The app serves plain HTTP inside the container. HTTPS and how it's reached from outside are up to the operator, see [self-hosting.md](self-hosting.md). This instance's operator (the author) uses private Tailscale (`tailscale serve`).
- **Alternative: the Cloudflare deployment** (Workers free plan), a single Worker serving both the website and the API at `*.workers.dev`. CI builds it, but nothing deploys there unless the operator chooses to.
- **CI:** GitHub Actions runs the tests on every push and builds both deployments. The repo is private for now, and the free plan includes 2,000 Actions minutes a month for private repos, so it stays $0. The repo goes public along with the app.

## Testing

- Vitest.
- Each adapter is tested against **saved real responses** from its source, so a test fails if the source changes its format. A script re-downloads them into the core package's test fixtures.
- Route tests run against `app.ts` with in-memory versions of the interfaces and a fake `fetch` that returns the saved responses. They go through the forecast route (request in, response out), not the parser's internals.
- The shared daily calculation is tested on its own with hand-made forecast intervals: 1-, 3-, 6- and 12-hour intervals weighted by their hours inside 06:00–18:00, intervals crossing local midnight, precipitation assigned by interval start, the 10-day cap, time zones far from UTC, the day the clocks change, ties, a partial first or last day and missing values. It also covers the switch to a precipitation condition from 0.5 mm ([ADR 0012](adr/0012-daily-condition-switches-to-precipitation-from-half-a-millimetre.md)): evening showers on a cloudy day, totals just under, at and rounding up to 0.5 mm, a drizzle day under 0.5 mm, ties and mixed snow and rain, an amount from a dry-condition interval, multi-hour weighting and a partial first day.
- Parser speed is measured by benchmarks, not unit tests, since a wall-clock limit fails on a slow or busy machine. `pnpm bench` times every source's parser on its largest saved response (FMI on the full Helsinki forecast, Met Éireann on the full Dublin XML forecast), and the FMI, SMHI, MeteoAlarm and Met Éireann warnings parsers on their saved feeds (Met Éireann's together with `warningsAt`, on a warning for all 26 counties). It also times the FMI radar scanner on the full saved WMS capabilities document. Run it after changing a parser; each should stay well under 5 ms.
- The reverse route is tested like the search route, against saved real Nominatim responses (a city, a village, the open sea).
- **Web app:** Vitest. Stores and the formatting module are tested without React, with `fake-indexeddb`. Components are tested with React Testing Library on happy-dom, against a fake `fetch` returning the backend's real response shapes, with `Services.radarMap` injecting a lightweight test renderer in place of WebGL MapLibre. No end-to-end browser tests in v1.

### Test rules

For anyone adding or changing tests, people and agents alike. `pnpm lint` enforces the ones marked *(lint)* in test files, and the [test reviewer](../.claude/agents/test-reviewer.md) applies the rest to every change.

**A test earns its place only if it would catch a realistic bug in behaviour users or the API contract depend on.** For example: a parser reading a saved response, the source and warnings policy for a country, an expiry being honoured, a warning matched to the right place, an error turning into the right status, a required credit being shown. If you can't name the bug a test catches, don't write it.

These don't earn a place, so don't write them:

- **Restating config or constants:** "the cron runs at 5 PM", "the source name is FMI", "the URL is exactly …", "this table has entry X" *(lint, for imported constants)*.
- **Testing the library or the language:** what the framework, `Intl`, the typechecker or JavaScript already guarantee.
- **Near-duplicate cases on one code path:** every row of a symbol table, every failure that takes the same branch, every source that shares the code. Keep one or two examples *(lint: at most 10 `it.each` rows)*.
- **Trivial wiring:** getters, passthrough, the typed client, a function that only forwards its arguments.
- **Per-language copies of one UI test:** one non-English test per area is enough.
- **Lower-level duplicates of a public-seam test:** cover each behaviour in one place. A route test doesn't repeat a core table: it gets one example, plus what only the route does (validation, errors, caching).
- **Snapshots and tautologies:** no snapshot tests, no `expect` on a literal, no value compared with itself *(lint)*.

A file holds at most 30 tests, a `describe` block at most 15, nested at most 2 deep *(lint)*. Past that, merge or delete.

How to write the ones that do earn a place:

- **Test through public seams:** core functions, API routes, and the web app through `apps/web/src/test/harness.tsx`. Don't assert cache keys, internal call counts or private helpers. Assert what the caller sees: responses, the screen, and the requests sent upstream.
- **Fake only the outside world:** upstream `fetch` with saved real responses, the clock, geolocation, storage and the window size (the harness's `viewportWidth` option and `resizeTo`, which set happy-dom's window so `matchMedia` answers like a browser; phone width is the default), and scrolling an element into view (`lastScrolledIntoView`). No `vi.mock` *(lint)*. No hand-written fake that re-implements real logic, such as a fake adapter.
- **Deterministic:** use the injected clock, fake timers for debounce and intervals, and wait for a visible result (`findBy*`, `vi.waitFor`). No real-time sleeps *(lint)*. Speed goes in a `*.bench.ts` file, never in a test *(lint)*.
- **A "must not happen" check needs proof it can fail:** break the code once and watch it go red.
- **Test names describe current behaviour** in [glossary](../GLOSSARY.md) terms, never history ("replaces the old rule").
- **No focused tests:** don't commit `.only` *(lint)*.

## Known risks

1. **FMI XML on the Workers free plan:** converting the XML could exceed the 10 ms CPU limit per request. This doesn't affect self-hosting. Largely addressed: the `multipointcoverage` format is about 50 times smaller than `simple`, and a hand-written scanner took about 1 ms even on the large `simple` response, against about 39 ms for fast-xml-parser. The parser benchmark (`pnpm bench`, aim for under 5 ms) tracks it. It is a guide, not a Cloudflare measurement, because local `wrangler dev` doesn't enforce CPU limits. A real measurement on Cloudflare is done only if the operator decides to run the Cloudflare deployment. Options if it's ever too slow: request fewer fields, cache the converted result, or use the paid plan.
2. **SMHI** retired PMP3g on 2026-03-31. Use SNOW1g v1. Its older docs are out of date.
3. **Sources changing their terms or formats.** The saved-response tests catch format changes. Each source sits behind its own adapter so it can be replaced.
4. **FMI's warnings feed on the Workers free plan:** about 700 KB of CAP XML, parsed once per 10 minutes per instance and shared by every place ([ADR 0013](adr/0013-warnings-national-feeds-cached-whole-point-filtered-in-core.md)). The parse is tracked by `pnpm bench` (about 1.6 ms on a laptop for the 705 KB feed recorded 2026-11-26) and checked once on a deployed Worker before warnings merge.
5. **Met Éireann's county polygons in the cache:** a warning for all 26 counties carries every county's polygons, about 410 KB of JSON in the cache entry, which takes about 1.4 ms to parse on a laptop for each request that reads it from the Cloudflare Cache API or SQLite; `pnpm bench` times the parse and point filter (about 0.13 ms). Several nationwide warnings at once multiply that. Options if it's ever too slow: simplify further, or cache the warnings with county codes and look up the bundled polygons in core.
6. **MeteoAlarm's Atom feed carries the level only in its title, and region shapes change:** the level is parsed from the title's colour word, so a change of wording would be a parsing failure, which the saved-response tests catch. MeteoAlarm publishes a new region shape file every few months; an area whose code isn't in the bundled shapes is skipped and logged, which is the signal to rerun the generate script ([ADR 0017](adr/0017-meteoalarm-warnings-from-atom-without-full-text.md)).
7. **The Cache API on `*.workers.dev`:** Cloudflare documents it as working on custom domains and says nothing about `workers.dev`, which the Cloudflare deployment uses. If it's a no-op there, the Worker runs without a cache. Checked only if the operator runs the Cloudflare deployment. The fallback is KV, which allows 1,000 writes a day on the free plan.
