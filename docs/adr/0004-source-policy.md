# Source policy: official sources first, and different rules for warnings and radar

Official sources are the core of the app. An aggregator (Open-Meteo) is used only for places in a country with no national source, and every source carries a kind (`official` | `aggregator`) that the app shows as a badge. Warnings always come from the place's **national source**, whatever the place source is, because a warning is an official notice from the country's own service. Radar comes from the **place source**, because radar is part of the forecast the user chose. Fields a source doesn't provide are never estimated or filled in from another source.

## Consequences

- A place in a country without a national source gets Open-Meteo forecasts, with no warnings and no radar map.
- One place can show a forecast from SMHI and warnings from FMI. This is intentional, not a bug.

## Update 2026-11-28: official sources through a wrapper

Some government weather services have no usable API of their own, but a third-party wrapper passes on their data unchanged, such as Bright Sky for DWD's open data. Such a source counts as an **official source** and can be a country's national source. Its badge names the wrapper, for example "DWD · Official · Germany via Bright Sky", and its attribution credits both the weather service and the wrapper. A wrapper differs from an aggregator: it passes on one service's data, while an aggregator blends several.

- **Treating wrappers as aggregators:** Germany would fall back to Open-Meteo's blend, even though DWD's own data is freely available one step away.
- **Building on the raw official files instead** (MOSMIX): it needs file processing that Workers can't do, for the same data.
