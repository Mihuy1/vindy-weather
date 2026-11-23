# Docs

Source of truth for what we're building and why.

| Doc | Purpose | Status |
|---|---|---|
| [PRD.md](PRD.md) | What the product is, who it's for, what's in scope and what's **out of scope** | Agreed |
| [architecture.md](architecture.md) | How it's built: repo layout, adapters, API, runtimes, deployment, risks | Agreed |
| [../GLOSSARY.md](../GLOSSARY.md) | The agreed terms: what each word means and which words to avoid. | Agreed |
| [sources.md](sources.md) | Facts about each weather and radar source: API, coverage, terms, attribution, quirks | Research, 2026-11-23 |
| [self-hosting.md](self-hosting.md) | Running your own copy and exposing it | Agreed |
| [adr/](adr/) | Architecture Decision Records, one file per decision | 0001–0007 |

## Decisions

1. [0001: Installable web app instead of store apps](adr/0001-pwa-instead-of-store-apps.md)
2. [0002: Portable backend that every source goes through](adr/0002-portable-backend-all-sources-proxied.md)
3. [0003: React + Vite and Hono, not Expo](adr/0003-stack-react-vite-hono.md)
4. [0004: Source policy](adr/0004-source-policy.md)
5. [0005: Shared condition taxonomy and daily weather aggregation](adr/0005-condition-taxonomy-and-daily-aggregation.md)
6. [0006: Time-zone-independent source forecasts, coordinate rounding, and expiry capping](adr/0006-timezone-independent-caching-and-etiquette.md)
7. [0007: FMI request window and SmartSymbol night-code handling](adr/0007-fmi-request-window-and-smartsymbol-night-codes.md)

## Conventions

- The glossary comes first, then the PRD. Every doc uses glossary terms.
- The PRD comes before the architecture. Architecture follows from it, not the other way round.
- If a feature isn't in the PRD's in-scope list, it isn't being built. Adding something means editing the PRD first.
- The glossary and ADRs follow the `domain-modeling` skill's formats. An ADR is written only when a decision is hard to reverse, surprising without context, and the result of a real trade-off. If a decision changes, write a new ADR that supersedes the old one.
