# Docs

Source of truth for what we're building and why.

| Doc | Purpose | Status |
|---|---|---|
| [PRD.md](PRD.md) | What the product is, who it's for, what's in scope and what's **out of scope** | Agreed |
| [architecture.md](architecture.md) | How it's built: repo layout, adapters, API, runtimes, deployment, risks | Agreed |
| [../GLOSSARY.md](../GLOSSARY.md) | The agreed terms: what each word means and which words to avoid. | Agreed |
| [boundary-tiles.md](boundary-tiles.md) | The boundary tile format, lookup, failure rules, packaging and releases, and how another dataset can reuse them | Agreed, 2026-12-20 |
| [sources.md](sources.md) | Facts about each weather and radar source: API, coverage, terms, attribution, quirks | Research, 2026-11-23 |
| [translations.md](translations.md) | Where the Finnish, Swedish and Norwegian wording comes from, and the rules for changing it | Research, 2026-12-12 |
| [self-hosting.md](self-hosting.md) | Running your own copy and exposing it | Agreed |
| [adr/](adr/) | Architecture Decision Records, one file per decision | 0001–0018, 0020 |
| [mockups/app.html](mockups/app.html) | Screen mock-ups for the web app: layout and behaviour, not final visuals (icons are stand-ins) | Draft, 2026-11-24 |
| [mockups/warnings.html](mockups/warnings.html) | Warnings on the place page, the warning sheet and the places list | Draft, 2026-11-26 |
| [mockups/forecast-summary.html](mockups/forecast-summary.html) | The forecast summary under current conditions, with how each sentence is built | Draft, 2026-12-16 |
| [mockups/day-sheet.html](mockups/day-sheet.html) | The day sheet on phones and larger screens: calendar day switcher, summary, chart and day highlights | Agreed, 2026-12-20 |

## Decisions

1. [0001: Installable web app instead of store apps](adr/0001-pwa-instead-of-store-apps.md)
2. [0002: Portable backend that every source goes through](adr/0002-portable-backend-all-sources-proxied.md)
3. [0003: React + Vite and Hono, not Expo](adr/0003-stack-react-vite-hono.md)
4. [0004: Source policy](adr/0004-source-policy.md)
5. [0005: Shared condition taxonomy and daily weather aggregation](adr/0005-condition-taxonomy-and-daily-aggregation.md)
6. [0006: Time-zone-independent source forecasts, coordinate rounding, and expiry capping](adr/0006-timezone-independent-caching-and-etiquette.md)
7. [0007: FMI request window and SmartSymbol night-code handling](adr/0007-fmi-request-window-and-smartsymbol-night-codes.md)
8. [0008: Forecast intervals, and daily values always calculated from them](adr/0008-forecast-intervals-and-calculated-daily-values.md)
9. [0009: The backend cache keeps expired entries for conditional requests, but never serves them](adr/0009-cache-keeps-expired-entries-but-never-serves-them.md)
10. [0010: NWS uses the hourly forecast, not the raw grid data](adr/0010-nws-hourly-forecast-not-raw-grid.md)
11. [0011: Nominatim names the current location](adr/0011-nominatim-for-current-location.md)
12. [0012: The daily condition switches to precipitation from 0.5 mm](adr/0012-daily-condition-switches-to-precipitation-from-half-a-millimetre.md)
13. [0013: Warnings: national feeds are cached whole and filtered by point in core](adr/0013-warnings-national-feeds-cached-whole-point-filtered-in-core.md)
14. [0014: Warnings and place names follow the UI language when the source has it](adr/0014-warnings-and-place-names-follow-the-ui-language.md)
15. [0015: Warnings: bundle simplified official boundary polygons for geocode-only feeds](adr/0015-bundled-official-boundary-polygons-for-geocode-warnings.md)
16. [0016: Radar: automatic hybrid radar sources and direct tile loading](adr/0016-hybrid-radar-sources-and-direct-tile-loading.md)
17. [0017: Warnings: MeteoAlarm from its Atom feed, without the full text](adr/0017-meteoalarm-warnings-from-atom-without-full-text.md)
18. [0018: Forecast summary: written by fixed rules, the same for every source](adr/0018-forecast-summary-from-fixed-rules-for-every-source.md)

20. [0020: Preserve warning area boundaries at source precision](adr/0020-preserve-warning-area-boundaries.md)

## Conventions

- The glossary comes first, then the PRD. Every doc uses glossary terms.
- The PRD comes before the architecture. Architecture follows from it, not the other way round.
- If a feature isn't in the PRD's in-scope list, it isn't being built. Adding something means editing the PRD first.
- The glossary and ADRs follow the `domain-modeling` skill's formats. An ADR is written only when a decision is hard to reverse, surprising without context, and the result of a real trade-off. If a decision changes, write a new ADR that supersedes the old one.
