# Boundary tiles

The contract for the files that tell the backend which regions contain a place, following [ADR 0020](adr/0020-preserve-warning-area-boundaries.md). Terms follow [GLOSSARY.md](../GLOSSARY.md).

> Status: **the lookup is built and tested, but no deployment uses it yet.** Met Éireann and MeteoAlarm warnings still match the simplified polygons bundled in core. `node.ts` and `worker.ts` don't supply boundary files, and no dataset has been released.
>
> MeteoAlarm's area resolution is already delivered on those bundled polygons ([#144](https://github.com/Mihuy1/vindy-weather/issues/144)): resolution groups entries by warning and area and uses the entries current at fetch time. Marine codes exclude the whole group. Supplied polygons take precedence, followed by recognized explicit `EMMA_ID` codes and then aliases. A current land area that still cannot be resolved fails the feed. Moving it onto tiles is planned ([#147](https://github.com/Mihuy1/vindy-weather/issues/147)).

## Parts

| Part | Where | Job |
| --- | --- | --- |
| Generator | `packages/core/scripts/boundary-files.ts` | `generateBoundaryFiles({ dataset, regions, tilesPerDegree? })` turns source rings into a map from path to bytes |
| Format | `packages/core/src/boundaries/format.ts` | Paths, tile cells, checksums, decoding and tile containment |
| Geometry | `packages/core/src/boundaries/geometry.ts` | Shared edge test and containment for supplied polygons |
| Lookup | `packages/core/src/boundaries/lookup.ts` | `createRegionLookup(readFile)` returns `regionsAt(dataset, coordinates, requiredCodes?)`: the codes of every region containing the point |
| Reader | `readBoundaryFile` in `createApp` | `(path) => Promise<Uint8Array>`, supplied by the entry point. It rejects when the file can't be read |

A dataset is `{ id, version }`. Its files are `{id}/{version}/index.bin` and `{id}/{version}/{latCell}_{lonCell}.bin`. Any change to the source data or region codes needs a new version.

## Tiles

- Tiles are 0.5° squares by default (`tilesPerDegree: 2`). The generator accepts integer values from 1 to 255 and records the value in the index.
- A coordinate's cell is `floor(degrees × tilesPerDegree)`, for negative coordinates too: −8.46° is in cell −17. A tile owns its south and west edges. A point on a shared edge is looked up in the tile to its north or east.
- A polygon component is an outer ring with its holes. The whole component goes in every tile its bounding box touches, edges included, so any one tile is enough to decide whether the component contains a point.
- Coordinates are stored as the 64-bit numbers read from the source. Nothing is rounded, simplified, repaired or left out. The generator stops on a ring that isn't closed, a position outside the world, a region without components, or a repeated code. It doesn't detect self-intersections.

## File format (version 1)

Numbers are little-endian. `text` is a one-byte length followed by printable ASCII.

| File | Contents, in order |
| --- | --- |
| Both | `VNDB`, format version `u8`, kind `u8` (0 index, 1 tile), dataset id `text`, dataset version `text` |
| Index | tiles per degree `u8` (1–255); code count `u32` and each code `text`; tile count `u32` and each tile's name `text`, byte length `u32` and CRC-32 `u32`; CRC-32 of everything before it `u32` |
| Tile | tile name `text`; component count `u32`; then each component |
| Component | region code `text`; south, north, west, east `f64`; geometry byte length `u32`; ring count `u32`; each ring's point count `u32` and its points as longitude, latitude `f64` |

The byte length lets the lookup skip a component whose bounding box doesn't contain the point. A change to this layout needs a new `BOUNDARY_FORMAT_VERSION`.

## Matching

Tile lookup checks edges as it reads them from the binary file. FMI, SMHI and MeteoAlarm polygons use the same edge test on rings in memory. Both use even-odd containment and keep outer rings and holes separate, without synthetic bridges. A point inside a hole is outside the region. A point exactly on any ring, including a hole boundary, belongs to the region without snapping. An edge is always evaluated in the same canonical endpoint direction, so two regions sharing it get the same answer. Self-intersections follow even-odd parity. The lookup returns every match and never picks a nearest region, and overlapping areas are matched independently before deduplication.

Each coordinate means the shortest decimal that round-trips to its stored number, including scientific notation. For a sloped edge, the lookup trusts the floating-point sign when the computed determinant lies outside a conservative error bound around zero. The bound covers decimal-to-binary conversion and rounding in the differences, products and subtraction. It allows each difference an error of four times machine epsilon times the largest absolute coordinate, plus room for subnormal values, then propagates those errors through both products. Inside the bound, the lookup computes the determinant exactly with integers after scaling the decimals to a common exponent on each axis. Only an exact zero is on the edge. A point off the edge stays on its side however close it is.

## Results and failures

| Situation | Result |
| --- | --- |
| The tile isn't in the index | No regions: a successful lookup |
| The tile has no region containing the point | No regions: a successful lookup |
| The index or a listed tile is missing, corrupt, for another dataset, version or format, or is the web app's HTML | `BoundariesUnavailableError` |
| A required code isn't in the index | `BoundariesUnavailableError`, with the code in the logged cause |

A usable index is kept in memory for the life of the app. A failed read is never remembered, so the next request tries again.

## How warnings use it

A feed adapter with region codes sets `boundaries` to its dataset and puts `regionCodes` on its warnings instead of `polygons`. The [warnings route](architecture.md#warnings-route) then:

1. Gets the national feed from the shared cache. The key includes `WARNINGS_CACHE_VERSION`, the boundary format and the dataset's id and version. This separates region-code entries and updated polygon representations from older cached feeds. Bump `WARNINGS_CACHE_VERSION` (or the dataset version) when the cached warning shape changes or parsing rules change which warnings are kept.
2. Drops ended and replaced warnings. If none of the rest has region codes, it reads no boundary files.
3. Looks up the place's regions, reading at most one tile.
4. Keeps a warning when a supplied polygon or one of its region codes contains the place, then removes duplicates. Codes and geometry never reach the response.

A `BoundariesUnavailableError` becomes the same 502 as a source that isn't responding, which the app shows as "Warnings unavailable".

`metieRegionWarnings(dataset)` is the Met Éireann adapter in this form. The tests run it through the route with a saved feed and real Donegal coastline polygons. Production still registers `metieWarnings`.

## Reuse for Spain's municipality forecasts

[#127](https://github.com/Mihuy1/vindy-weather/issues/127) can use the generator, format, reader and lookup with its own dataset id, version and region codes. The two features share code, not files: each has its own index, releases and version, and either can ship first.

- **Matching rules stay with the caller.** Warnings use every match. Municipality forecasts can treat more than one match as ambiguous. `requiredCodes` is optional and only warnings need it.
- **Tile size is per dataset.** Pass `tilesPerDegree: 4` for 0.25° tiles.
- **Encoding differs from #127's plan.** Version 1 stores plain 64-bit coordinates, because MeteoAlarm's source has more than six decimals. Each point takes 16 bytes, twice the size of a pair of 32-bit integers. Budget for that difference before using this format for Spain. The delta-encoded microdegrees #127 describes would be a new format version.

## Measurements

Measured on 2026-12-20 with Node 26 on a laptop, using all 26 counties from the [Tailte Éireann source](sources.md) and no rounding beyond the six decimals requested from it. They don't predict Cloudflare CPU time.

- 73 tiles and one index, 16.4 MB uncompressed. The largest tile is 472 KB.
- A lookup in the largest tile took 1.15 ms (median) and 1.27 ms (95th percentile), including its checksum, with the file already in memory.
- 40,000 points, three quarters of them near a boundary, gave the same counties as a separate even-odd check of the source. All 16,178 sampled boundary vertices matched their own county.
