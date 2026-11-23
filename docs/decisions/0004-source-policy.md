# 0004: Source policy: official sources first, aggregators only to fill gaps

- Status: Accepted (2026-11-23)

## Decision
- **Sources:** official sources form the core (v1: FMI, SMHI, MET Norway, NWS). Aggregators (v1: Open-Meteo) are allowed **only where no official source covers a place**. Every source has a `kind` (`official` | `aggregator`), and the app shows it as a badge ("Official · *Country*" / "Aggregator").
- **Default source,** picked automatically when a place is added: Finland → FMI, Sweden → SMHI, Norway → MET Norway, US → NWS, everywhere else → Open-Meteo. The user can change the place source to any source that covers the place, but not the default source itself. Sources that don't cover a place are hidden.
- **Warnings** always come from **the national source of the place's country**, whatever the place source is.
- **Radar (after v1)** comes from **the place source**, and only if that source offers map-ready radar (at launch: FMI and NWS/NOAA). No unofficial radar.
- **Fidelity:** show only fields the source provides. Never estimate or blend values.

## Consequences
- Places in a country without a national source get Open-Meteo forecasts with no warnings and no radar map.
- Warnings and radar follow different rules on purpose. Warnings are an official notice from the national source, while radar is part of the place source.
- Adding a source means writing one adapter in `packages/core`, plus testing it against saved real responses.
