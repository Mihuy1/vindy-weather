# Time-zone-independent source forecasts, coordinate rounding, and expiry capping

Source adapters return a `SourceForecast` containing every forecast hour in UTC without any time-zone grouping, so cached responses can be keyed solely by `(source, rounded coordinates)` and reused across requests regardless of time zone. Time-zone-dependent slicing (`buildForecast`) and daily aggregation (`dailyFromHourly`) run after fetching/caching.

All adapters round coordinates to 4 decimal places (`roundCoordinates`) before fetching and caching, because MET Norway rejects coordinates with more than 4 decimals and rounding improves cache hit rates. Forecast cache expiry (`expiresAt`) respects the source's `Cache-Control` `max-age` but is capped at one hour (and defaults to one hour when absent), because upstream services such as FMI send long `max-age` headers (6 hours) while regenerating near-term forecast hours roughly hourly.

## Considered Options

- **Keying cache by `(source, lat, lon, timeZone)`:** duplicates upstream fetches for the same point whenever callers pass different time zone identifiers.
- **Trusting upstream `Cache-Control` verbatim:** leaves near-term forecasts stale for up to 6 hours on FMI.
- **Rounding coordinates only in the MET Norway adapter:** inconsistent cache keys across adapters.

## Consequences

- Adapters must include enough leading hours (where the upstream supports it) for `buildForecast` to build a full local "today" row without knowing the caller's time zone.
- Coordinates are normalized to ~11 m precision across all sources.
