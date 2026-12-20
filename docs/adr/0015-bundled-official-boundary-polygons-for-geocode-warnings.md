# Warnings: bundle simplified official boundary polygons for geocode-only feeds

> Partly superseded by [ADR 0020](0020-preserve-warning-area-boundaries.md) for warning area boundaries and storage.

Some government weather services publish warnings only by region code, with no inline polygons and no point-query endpoint. Met Éireann's live warnings feed (`warning_IRELAND.json`), for example, lists Ireland's 26 counties by FIPS code (`EI01`–`EI31`), and Met Éireann's custom open-data licence requires showing its warnings alongside its forecasts.

For a geocode-only feed where an official open-licensed boundary dataset exists, we bundle simplified polygons in `packages/core`, mapped to the feed's region codes, and keep the warnings adapter a feed adapter (see [ADR 0013](0013-warnings-national-feeds-cached-whole-point-filtered-in-core.md)). The adapter attaches each warning's resolved polygons so `warningsAt` filters by coordinates with the same point-in-polygon check used for inline-polygon feeds. Ireland uses Tailte Éireann's *Counties – National Statutory Boundaries* (CC BY 4.0), which matches Met Éireann's 26 counties one to one.

## Considered Options

- **Use MeteoAlarm's feed and region file instead of the direct feed:** MeteoAlarm's per-country JSON is undocumented (intermittent HTTP 500s) and adds MeteoAlarm's wrapper badge and delay notice, whereas Met Éireann publishes a documented direct JSON feed that already excludes marine warnings and advisories. MeteoAlarm is used for countries without a direct feed, or where a direct feed adds nothing over MeteoAlarm; [ADR 0017](0017-meteoalarm-warnings-from-atom-without-full-text.md) bundles MeteoAlarm's own region shapes the same way for those countries.
- **Match warnings by region name from geocoding:** avoids bundling shapes, but Open-Meteo's geocoding returns Irish provinces ("Leinster") rather than counties, and Nominatim's naming varies by place.
- **Use Eurostat GISCO NUTS boundaries:** public downloads are restricted to non-commercial use under EuroGeographics IP, and NUTS does not cover FIPS or `EMMA_ID` codes.

## Consequences

- Every bundled boundary dataset must have a verified open licence compatible with Vindy Weather (such as CC BY 4.0) and be credited on the Attributions screen with any required disclaimer.
- Shapes are simplified before committing so `packages/core` stays small and point-in-polygon checks stay well within Cloudflare Workers' CPU budget.
