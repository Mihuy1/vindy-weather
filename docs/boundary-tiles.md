# Boundary tiles

The contract for the files that tell the backend which regions contain a place, following [ADR 0020](adr/0020-preserve-warning-area-boundaries.md). Terms follow [GLOSSARY.md](../GLOSSARY.md).

> Status: **the lookup and packaging are built and tested, but no dataset is pinned yet.** Both deployments package the pinned releases and can read them. The [manifest](../packages/core/src/boundaries/manifest.json) is empty, and Met Éireann and MeteoAlarm warnings still match the simplified polygons bundled in core until [#146](https://github.com/Mihuy1/vindy-weather/issues/146) and [#147](https://github.com/Mihuy1/vindy-weather/issues/147).
>
> MeteoAlarm's area resolution is already delivered on those bundled polygons ([#144](https://github.com/Mihuy1/vindy-weather/issues/144)): resolution groups entries by warning and area and uses the entries current at fetch time. Marine codes exclude the whole group. Supplied polygons take precedence, followed by recognized explicit `EMMA_ID` codes and then aliases. A current land area that still cannot be resolved fails the feed. Moving it onto tiles is planned ([#147](https://github.com/Mihuy1/vindy-weather/issues/147)).

## Parts

| Part | Where | Job |
| --- | --- | --- |
| Generator | `packages/core/scripts/boundary-files.ts` | `generateBoundaryFiles({ dataset, regions, tilesPerDegree? })` turns source rings into a map from path to bytes |
| Format | `packages/core/src/boundaries/format.ts` | Paths, tile cells, checksums, decoding and tile containment |
| Geometry | `packages/core/src/boundaries/geometry.ts` | Shared edge test and containment for supplied polygons |
| Lookup | `packages/core/src/boundaries/lookup.ts` | `createRegionLookup(readFile)` returns `regionsAt(dataset, coordinates, requiredCodes?)`: the codes of every region containing the point |
| Reader | `readBoundaryFile` in `createApp` | `(path) => Promise<Uint8Array>`, supplied by the entry point. It rejects when the file can't be read. `boundary-files-node.ts` reads local files and `boundary-files-cloudflare.ts` reads the Worker's static assets |
| Manifest | `packages/core/src/boundaries/manifest.json` | The pinned releases: dataset id and version, the archive's SHA-256, and each source's URL, retrieval date and SHA-256 |
| Packing | `packages/core/scripts/pack-boundaries.ts` | Turns a reviewed source file into a release archive and pins it |
| Preparation | `packages/core/scripts/prepare-boundaries.ts` | Verifies the pinned archives and extracts them into a deployment package |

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

## Packaging

The same preparation script packages the files for both deployments:

1. It takes each pinned archive from `packages/core/boundary-cache/`, outside all build output. If the archive isn't there or its SHA-256 is wrong, it downloads it from the manifest repository's GitHub Release.
2. It checks the SHA-256, then that the archive holds exactly the index and the tiles the index lists, with matching sizes and checksums. Any other path, link or file is refused.
3. Only when every dataset has passed does it replace the output folder, so a rollback leaves no files from the other version. An output that is already right isn't touched.

Any failure stops the build.

| | Cloudflare | Self-hosted |
| --- | --- | --- |
| Runs in | Wrangler's custom build (`build.command` in `wrangler.jsonc`), for `wrangler deploy` and `wrangler dev`. It needs the web build first and fails without it | The `boundaries` stage of the `Dockerfile`. Without Docker, run `pnpm --filter @vindy/api boundaries:prepare` |
| Output | `apps/web/dist/boundaries/` | `apps/api/boundaries/` |
| Read through | The `ASSETS` binding | The local filesystem |
| Reuse | `packages/core/boundary-cache/` | The same folder when the host has it, then Docker's layer cache |

Neither deployment contacts GitHub after it's built. The browser can't download the files: the Worker answers `/boundaries/*` itself with a 404, and Node keeps them outside the folder it serves. The web build creates the offline cache list before the files exist and includes only JS, CSS, HTML and SVG.

An archive is an uncompressed tar with sorted paths and no timestamps, so the same source gives the same SHA-256 on any machine. Compressed output can differ between Node versions and platforms.

`pnpm --filter @vindy/api worker:check` sets `SKIP_BOUNDARIES=1`, so checking an unrelated change never downloads a dataset. Never set it for a real deployment: a feed that needs the missing files would answer "Warnings unavailable".

Wrangler's custom build replaces its own file watcher, so `watch_dir` lists every source folder the Worker is bundled from. Add new ones there.

### Release a dataset

1. Pack the reviewed source, a GeoJSON file with one feature per region:

   ```sh
   pnpm --filter @vindy/core boundaries:pack --id <id> --version <version> \
     --source <absolute path> --source-url <url> --retrieved <YYYY-MM-DD> --code-property <property>
   ```

   This writes `{id}-{version}.tar` to the cache and pins it in the manifest. A source that needs more than a property for its region codes calls `createBoundaryRelease` from its own script instead. A version already in the manifest can't be packed again with other contents.
2. Review the source, the archive and the manifest diff. Anyone with the same source file can run the same command and compare the SHA-256.
3. After approval, and before merging the pin, publish the archive with the `gh release create` command the script prints. The command fails if the tag already exists.
4. Delete the local archive and run `pnpm --filter @vindy/api boundaries:prepare` to check the published copy. Then merge the pin.

Published releases are permanent: never replace or delete their archives, because older commits need them for rollback. Until step 3 is done, builds work only on a machine whose cache has the archive.

A feed adapter should take its dataset version from the manifest, so that changing the pin also changes the files it reads and its cache key.

### Roll back

Revert the commit that changed the pin, then build and deploy as usual. The earlier archive comes from the cache or its GitHub Release. If the change also touched region mappings or the adapter, revert those in the same commit.

### Checks

- The preparation tests cover a clean build, reuse without a network, corruption, unsafe archives and rollback.
- `pnpm build && pnpm --filter @vindy/api boundaries:check` packages a small archive of four Donegal islands with the Worker's real configuration, then sends the same warning requests to Node and to a local Worker. It does this for version 2 and again after rolling back to version 1.
- The `Boundary packaging` workflow runs that check, packages the pinned releases, and builds and queries the Docker image with no network. It runs only when packaging, boundary or dependency files change.

These run in Cloudflare's local runtime, not on Cloudflare. CPU time, memory and reads of deployed assets are still to be measured on a preview Worker ([#152](https://github.com/Mihuy1/vindy-weather/issues/152)).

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
