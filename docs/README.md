# Docs

Source of truth for what we're building and why.

| Doc | Purpose | Status |
|---|---|---|
| [PRD.md](PRD.md) | What the product is, who it's for, what's in scope and what's **out of scope** | Agreed |
| [architecture.md](architecture.md) | How it's built: repo layout, adapters, API, runtimes, deployment, risks | Agreed |
| [GLOSSARY.md](GLOSSARY.md) | The agreed terms: what each word means, what to avoid, what it's called in code | Agreed |
| [sources.md](sources.md) | Facts about each weather and radar source: API, coverage, terms, attribution, quirks | Research, 2026-11-23 |
| [self-hosting.md](self-hosting.md) | Running your own copy and exposing it | Agreed |
| [decisions/](decisions/) | Architecture Decision Records (ADRs), one file per decision | 0001–0005 |

## Decisions

1. [0001: Installable web app instead of store apps](decisions/0001-pwa-instead-of-store-apps.md)
2. [0002: Portable backend, self-hosted first, every source through it](decisions/0002-portable-backend-all-sources-proxied.md)
3. [0003: Stack: React + Vite, Hono, TypeScript](decisions/0003-stack-react-vite-hono.md)
4. [0004: Source policy](decisions/0004-source-policy.md)
5. [0005: Network exposure is up to the operator](decisions/0005-exposure-is-the-operators-concern.md)

## Conventions

- The glossary comes first, then the PRD. Every doc uses glossary terms.
- The PRD comes before the architecture. Architecture follows from it, not the other way round.
- If a feature isn't in the PRD's in-scope list, it isn't being built. Adding something means editing the PRD first.
- Decisions that are hard to reverse get an ADR in `decisions/` named `NNNN-short-title.md`. Never edit an accepted ADR. If a decision changes, write a new ADR that supersedes it.
