# Glossary

> Agreed 2026-11-23. Every doc, the code and the app's UI use these terms. When you need a new term, add it here first.
> **Avoid** lists words that mean the same thing but must not be used. **Code name** is the identifier the code uses.

## Product

| Term | Definition | Avoid | Code name |
|---|---|---|---|
| **Source** | A weather service the app can get data from, such as FMI or Open-Meteo. | provider, API, service, data provider | `Source`, `SourceId` |
| **Official source** | A source run by a government weather service (FMI, SMHI, MET Norway, NWS). Shown in the app with an "Official · *Country*" badge. | government service, national institute, met office | `kind: 'official'` |
| **Aggregator** | A free source that repackages official models, allowed only where no official source covers a place (v1: Open-Meteo). Shown in the app with an "Aggregator" badge. | fallback, third-party source | `kind: 'aggregator'` |
| **National source** | The official source responsible for a given country (Finland → FMI, Sweden → SMHI, Norway → MET Norway, US → NWS). Warnings always come from it. Some countries have none. | home source, country source | `nationalSource(country)` |
| **Country with a national source** | The phrase to use when it matters whether a place's country has a national source. In those countries, the default source is the national source and warnings are shown. Everywhere else, the default source is Open-Meteo and there are no warnings or radar map. | launch area, supported country, fallback area, rest of world | — |
| **Place** | An entry in the user's list, with a name, coordinates, country, time zone and place source. | location, saved location, city | `Place` |
| **Current location** | A special place whose coordinates come from the device's GPS, used only with the user's permission. | my location, GPS place | `Place` with `isCurrentLocation: true` |
| **Coordinates** | A latitude/longitude point, rounded to 4 decimal places before any request. | location, position, latlon | `Coordinates` (`lat`, `lon`) |
| **Default source** | The source the app picks automatically when a place is added: its national source if there is one, otherwise Open-Meteo. The user can't change it. They change the place source instead. | fallback source, built-in default | `defaultSource(place)` |
| **Place source** | The source a place currently uses. It starts as the default source and the user can switch it to any source that covers the place. | chosen source, selected source, current source, preferred source | `place.source` |
| **Coverage** | The area where a source returns forecasts. A source **covers** a place if the place's coordinates are inside it. Sources that don't cover a place are never shown for it. | supported area, region | `covers(coordinates)` |
| **Attribution** | The credit text and link a source's license requires. Always visible wherever that source's data appears. | credits, copyright line | `attribution` |

## Data

| Term | Definition | Avoid | Code name |
|---|---|---|---|
| **Forecast** | All the data from one source for one place, fetched at one moment. Made up of current conditions, the hourly forecast and the daily forecast. | weather data, report | `Forecast` |
| **Current conditions** | The place source's forecast for the current hour. Never station readings. | now, current weather, observations | `forecast.current` |
| **Hourly forecast** | The forecast in hourly steps, about 48 hours ahead. | hourlies | `forecast.hourly` |
| **Daily forecast** | The forecast per day, for as many days as the source provides. | long-range, 10-day | `forecast.daily` |
| **Observation** | A reading measured at a weather station. Not in v1. | current conditions | — |
| **Warning** | An official notice of dangerous weather from a place's national source. NWS calls these "alerts" in its API, but we always say warning. | alert, advisory, notice | `Warning` |
| **Source symbol** | A source's own code describing the weather, such as FMI WeatherSymbol3 `31` or MET Norway `lightrainshowers_day`. Exists only inside adapters. | weather code, icon | `sourceSymbol` |
| **Condition** | Our own shared set of weather states, such as `light-rain-showers`. Each one has exactly one Meteocons icon. Every adapter converts its source symbols into conditions. | weather code, icon, symbol | `Condition` |
| **Common format** | The shared data shape every adapter returns, whatever the source. | normalized format, schema | the `Forecast` and `Warning` types |
| **Unit system** | Metric or imperial. Set from the browser's region and changeable by the user. | units setting, measurement system | `UnitSystem` |
| **Radar map** | The map screen showing precipitation radar. Not in v1. Only shown when the place source offers radar. | rain map (fine in the app's UI, not in the docs) | `RadarMap` |
| **Radar frame** | One radar image at one moment. | tile set, snapshot | `RadarFrame` |
| **Radar loop** | The radar frames from about the last 30 minutes up to the latest one, animated. | animation, timeline | `RadarLoop` |

## System

| Term | Definition | Avoid | Code name |
|---|---|---|---|
| **Adapter** | The code for one source that fetches its data and converts it to the common format. There are forecast adapters and warning adapters. | parser, client, integration, connector | `SourceAdapter`, `WarningAdapter` |
| **Cached forecast** | The last forecast kept for a place, in the browser or in the backend's cache. | old data, saved forecast | — |
| **Expiry** | When the source says its data goes stale, taken from its `Expires` / `Cache-Control` headers. A forecast is only refreshed after its expiry. | stale, TTL (fine in code) | `expiresAt` |
| **Offline** | No network. The app shows the cached forecast labelled "updated X ago". | offline mode, no-connection mode | — |
| **Deployment** | One way of running the backend. There are two: the **self-hosted deployment** (Node in Docker) and the **Cloudflare deployment** (Workers). | target, platform, environment, runtime | `node.ts`, `worker.ts` |
| **Runtime interfaces** | `Cache`, `Store` and `Scheduler`, the only things the backend uses from where it runs. Each deployment implements them. | ports, drivers | `Cache`, `Store`, `Scheduler` |
| **Instance** | One running copy of Vindy Weather. | server, install, host | — |
| **Operator** | Whoever runs an instance. They set `CONTACT` and decide how it's reached. | host, admin, owner | — |
| **User** | A person using the app. The same person can also be the operator, but the docs keep the two roles separate. | customer, visitor | — |
| **Platform** | A kind of device the app runs on: iOS, Android or desktop. | target | — |
| **Environment** | The dev or production setting of an instance. | stage | — |
| **`CONTACT`** | Required setting that the operator provides, used in the User-Agent header that MET Norway and NWS require. An instance refuses to start without it. | contact email, UA string | `CONTACT` |
