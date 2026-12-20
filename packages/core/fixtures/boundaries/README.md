# Boundary fixtures

- `donegal-islands.geojson`: four of the 2,352 polygon components of County Donegal in Tailte Éireann's *Counties – National Statutory Boundaries – 2019 – Generalised 20m* (CC BY 4.0), with every coordinate unchanged. Recorded 2026-12-20 from the FeatureServer query in `packages/core/scripts/generate-ie-counties.ts` (SHA-256 of the full response: `67e663e60427188f4b617b477263ded2f696dea683155fbdfa1758a0eb4de4b9`). Tailte Éireann doesn't name the components, so they are identified by position:
  1. an island of 0.132 km² near 55.0000, −8.4575, which crosses the tile edge at 55° N
  2. an island of 0.076 km² near 54.9950, −8.4555, below the former 0.1 km² cut-off
  3. a rock near 54.8018, −8.5000, which crosses the tile edge at 8.5° W
  4. an island whose northernmost point is 55.37, −7.281849, at a tile edge with 100 tiles per degree
- `donegal-islands.source.json` records the URL, retrieval date and SHA-256 of the full source response used to make the fixture.
- `county-samples.json` supplies the other 25 codes for the nationwide feed. For each county it closes the first three vertices of a shortest outer ring from the same Tailte Éireann response as a triangle. Cork also has a synthetic triangle around the city for the UI and language tests. The Donegal–Leitrim border test closes three consecutive Donegal vertices and four consecutive Leitrim vertices that share an edge in the same way. These extracts exercise lookup only at the selected points.
- `meteoalarm-samples.json` holds unmodified source-precision extracts from `MeteoAlarm_Geocodes_2026_11_13.json` (SHA-256 `28a09e1193b55b036c52226b91f225e6fbddb578d8505a1dad5e8991b34c53a6`) plus the OpenStreetMap outlines for Monaco (`FR029`, relation 1124039, SHA-256 `f7bec5b143c38a8985305bafe851fad30bbb8bffacf3c4c9389ea98a3581e024`) and San Marino (`IT008`, relation 54624, SHA-256 `36a4c33a095fc26cf2239e094811d5eb334f922e43da74141d5668dc27528da5`), all retrieved 2026-12-20:
  - Enclave: Graz (`AT601`) and Graz-Umgebung (`AT606`, with its hole around Graz)
  - Overlap: Paris et Petite Ceinture (`FR067`) and Paris (`FR101`)
  - Small states and saved-feed regions: Alpes-Maritimes + Monaco (`FR029`), Emilia-Romagna + San Marino (`IT008`), Hérault (`FR020`), Gard (`FR022`), Groningen (`NL007`), Flevoland (`NL008`)
  - Croatian island: component 0 of Zadarska županija (`HR023`), a 77 m × 99 m island near 43.823235, 15.5137 (below the former 100 m simplification tolerance)
  - Three-vertex stub triangles for the other codes present in the saved French, Italian and Austrian Atom feeds so the fixture index recognises every code in those feeds.
