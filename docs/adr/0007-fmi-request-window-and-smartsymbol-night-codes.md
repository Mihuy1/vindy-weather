# FMI request window and SmartSymbol night-code handling

The FMI adapter requests hourly `multipointcoverage` data starting 25 hours before the current UTC hour (`PAST_HOURS = 25`) and spanning 12 days (`REQUEST_SPAN_MS`). Starting 25 hours back guarantees coverage of today's local midnight in any IANA time zone—including 25-hour DST fall-back days—without making the upstream request depend on the caller's time zone (see [0006](0006-timezone-independent-caching-and-etiquette.md)). Asking for 12 days works around FMI's 72-hour default when `endtime` is omitted; the edited forecast runs ~9.4 days out, and trailing all-`NaN` hours are dropped during parsing.

For `SmartSymbol`, FMI adds `100` to the day code when the sun is below the horizon. Although FMI's documentation lists night variants for only a subset of codes, live responses emit `+100` night codes for the remaining codes as well (e.g. 107, 109, 111, 117, 127, 137, 138, 147, 157, 158). Therefore `mapSmartSymbol` accepts `code + 100` for every documented day code and sets `isDaylight: false`. Any undocumented or non-integer code throws an error rather than guessing a fallback condition.

## Considered Options

- **Allowing only the subset of night codes listed in FMI's docs:** fails on real FMI responses.
- **Falling back to a default condition on unknown SmartSymbol codes:** silently hides upstream schema changes instead of failing fast.
- **Computing `starttime` from the caller's time zone:** breaks time-zone-independent caching.

## Consequences

- Unknown FMI SmartSymbol codes surface immediately as `SourceUnavailableError` (HTTP 502) and are caught by saved-response tests.
- Every FMI request transfers ~25 extra past hours (~4 KB) in exchange for time-zone-independent cache keys.
