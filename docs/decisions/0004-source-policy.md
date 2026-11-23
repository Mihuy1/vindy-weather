# 0004: Source policy: government services first, aggregators only to fill gaps

- Status: Accepted (2026-11-23)

## Decision
- **Forecast sources:** government weather services form the core (v1: FMI, SMHI, MET Norway, NWS). Free open aggregators (v1: Open-Meteo) are allowed **only to fill coverage gaps**, and the app labels them as aggregators.
- **Default source per place:** Finland → FMI, Sweden → SMHI, Norway → MET Norway, US → NWS, everywhere else → Open-Meteo. The user can switch to any source that covers the place. Sources that don't cover it are hidden.
- **Warnings** always come from **the national service of the location's country**, whatever forecast source is chosen.
- **Radar (after v1)** comes from **the chosen forecast source**, and only if that source offers map-ready radar (at launch: FMI and NWS/NOAA). No unofficial radar.
- **Fidelity:** show only fields the source provides. Never estimate or blend values.

## Consequences
- Locations outside the launch area get Open-Meteo forecasts with no warnings and no radar.
- Warnings and radar follow different rules on purpose. Warnings are an official notice from the country's own service, while radar is part of the source the user chose.
- Adding a source means writing one adapter in `packages/core`, plus testing it against saved real responses.
