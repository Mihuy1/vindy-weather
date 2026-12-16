# Source policy: official sources first, and different rules for warnings and radar

## Original decision (amended below and by [ADR 0016](0016-hybrid-radar-sources-and-direct-tile-loading.md))

Official sources are the core of the app. An aggregator (Open-Meteo) is used only for places in a country with no national source, and every source carries a kind (`official` | `aggregator`) that the app shows as a badge. Warnings always come from the place's **national source**, whatever the place source is, because a warning is an official notice from the country's own service. Radar comes from the **place source**, because radar is part of the forecast the user chose. Fields a source doesn't provide are never estimated or filled in from another source.

## Consequences

- A place in a country without a national source gets Open-Meteo forecasts, with no warnings and no radar map.
- One place can show a forecast from SMHI and warnings from FMI. This is intentional, not a bug.

## Update 2026-11-28: official sources through a wrapper

Some government weather services have no usable API of their own, but a third-party wrapper passes on their data unchanged, such as Bright Sky for DWD's open data. Such a source counts as an **official source** and can be a country's national source. Its badge names the wrapper, for example "DWD · Official · Germany via Bright Sky", and its attribution credits both the weather service and the wrapper. A wrapper differs from an aggregator: it passes on one service's data, while an aggregator blends several.

- **Treating wrappers as aggregators:** Germany would fall back to Open-Meteo's blend, even though DWD's own data is freely available one step away.
- **Building on the raw official files instead** (MOSMIX): it needs file processing that Workers can't do, for the same data.

## Update 2026-11-28: warnings come from the country's weather service, not only its national source

A country's government weather service can publish usable warnings even when its forecasts can't be used (Estonia), or when its forecast is reached only through an aggregator (France). So warnings come from **the government weather service of the place's country**, directly or through a wrapper such as MeteoAlarm, whether or not that service is the country's national source. A country whose service publishes no usable warnings (such as Russia) gets none. Places in a country without a national source still get Open-Meteo forecasts by default; other covering official sources, such as MET Norway or FMI for Estonia, are offered in the source picker.

## Update 2026-12-16: Open-Meteo can be chosen for every place

Users can choose Open-Meteo for any place, including when a national source is unavailable. This follows PRD principle 5. The trade-off is that users can choose a blended forecast even where an official forecast exists. The picker labels Open-Meteo as “Aggregator” and keeps the national source as the default wherever there is one.

Warnings and radar still follow the place's country. A user who chooses Open-Meteo for Helsinki still gets FMI's warnings and radar.
