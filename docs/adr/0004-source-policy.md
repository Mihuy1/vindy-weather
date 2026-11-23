# Source policy: official sources first, and different rules for warnings and radar

Official sources are the core of the app. An aggregator (Open-Meteo) is used only for places in a country with no national source, and every source carries a kind (`official` | `aggregator`) that the app shows as a badge. Warnings always come from the place's **national source**, whatever the place source is, because a warning is an official notice from the country's own service. Radar comes from the **place source**, because radar is part of the forecast the user chose. Fields a source doesn't provide are never estimated or filled in from another source.

## Consequences

- A place in a country without a national source gets Open-Meteo forecasts, with no warnings and no radar map.
- One place can show a forecast from SMHI and warnings from FMI. This is intentional, not a bug.
