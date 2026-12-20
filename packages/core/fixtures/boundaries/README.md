# Boundary fixtures

- `donegal-islands.geojson`: four of the 2,352 polygon components of County Donegal in Tailte Éireann's *Counties – National Statutory Boundaries – 2019 – Generalised 20m* (CC BY 4.0), with every coordinate unchanged. Recorded 2026-12-20 from the FeatureServer query in `packages/core/scripts/generate-ie-counties.ts` (SHA-256 of the full response: `67e663e60427188f4b617b477263ded2f696dea683155fbdfa1758a0eb4de4b9`). Tailte Éireann doesn't name the components, so they are identified by position:
  1. an island of 0.132 km² near 55.0000, −8.4575, which crosses the tile edge at 55° N
  2. an island of 0.076 km² near 54.9950, −8.4555, below the former 0.1 km² cut-off
  3. a rock near 54.8018, −8.5000, which crosses the tile edge at 8.5° W
  4. an island whose northernmost point is 55.37, −7.281849, at a tile edge with 100 tiles per degree
- `donegal-islands.source.json` records the URL, retrieval date and SHA-256 of the full source response used to make the fixture.
- `county-samples.json` supplies the other 25 codes for the nationwide feed. For each county it closes the first three vertices of a shortest outer ring from the same Tailte Éireann response as a triangle. Cork also has a synthetic triangle around the city for the UI and language tests. The Donegal–Leitrim border test closes three consecutive Donegal vertices and four consecutive Leitrim vertices that share an edge in the same way. These extracts exercise lookup only at the selected points.
