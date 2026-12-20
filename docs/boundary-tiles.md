# Boundary tiles

The contract for the files that tell the backend which regions contain a place, following [ADR 0020](adr/0020-preserve-warning-area-boundaries.md). Terms follow [GLOSSARY.md](../GLOSSARY.md).

> Met Éireann (`ie-counties`) and MeteoAlarm region-code feeds (`meteoalarm-regions`) both use [pinned source-precision boundary tiles](../packages/core/src/boundaries/manifest.json) on both deployments.
>
> MeteoAlarm's area resolution groups entries by warning and area and uses the entries current at fetch time. Marine codes exclude the whole group (`XX8nn`, except `AT801`–`AT804`). Supplied polygons take precedence, followed by every recognized explicit `EMMA_ID` code, or every recognized alias if there are none. A current land area that still cannot be resolved fails the feed. Polygon-only MeteoAlarm countries (`EE`, `GB`, `LU`, `CH`, `LI`, `SI`, `LV`, `UA`, `AD`, `IS`, `IL`) have no boundary dataset attached and never read tiles.

## Parts

| Part | Where | Job |
| --- | --- | --- |
| Generator | `packages/core/scripts/boundary-files.ts` | `generateBoundaryFiles({ dataset, regions, tilesPerDegree? })` turns source rings into a map from path to bytes |
| Format | `packages/core/src/boundaries/format.ts` | Paths, tile cells, checksums, decoding and tile containment |
| Geometry | `packages/core/src/boundaries/geometry.ts` | Shared edge test and containment for supplied polygons |
| Lookup | `packages/core/src/boundaries/lookup.ts` | `createRegionLookup(readFile)` returns `regionsAt(dataset, coordinates, requiredCodes?)`: the codes of every region containing the point |
| Reader | `readBoundaryFile` in `createApp` | `(path) => Promise<Uint8Array>`, supplied by the entry point. It rejects when the file can't be read. `boundary-files-node.ts` reads local files and `boundary-files-cloudflare.ts` reads the Worker's static assets |
| Manifest | `packages/core/src/boundaries/manifest.json` | The pinned releases: dataset id and version, the archive's SHA-256, and each source's URL, retrieval date and SHA-256 |
| Packing | `packages/core/scripts/pack-boundaries.ts` | Takes a reviewed GeoJSON source. `packAndPinBoundaryRelease` in `boundary-releases.ts` also accepts custom region mappings and multiple sources |
| Preparation | `packages/core/scripts/prepare-boundaries.ts` | Verifies the pinned archives and extracts them into a deployment package |

A dataset is `{ id, version }`. Its files are `{id}/{version}/index.bin` and `{id}/{version}/{latCell}_{lonCell}.bin`. Any change to the source data or region codes needs a new version.

## Tiles

- Tiles are 0.5° squares by default (`tilesPerDegree: 2`). The generator accepts integer values from 1 to 255 and records the value in the index.
- A coordinate's cell is `floor(degrees × tilesPerDegree)`, for negative coordinates too: −8.46° is in cell −17. A tile owns its south and west edges. A point on a shared edge is looked up in the tile to its north or east.
- A polygon component is an outer ring with its holes. The whole component goes in every tile its bounding box touches, edges included, so any one tile is enough to decide whether the component contains a point.
- Coordinates are stored as the 64-bit numbers read from the source. Nothing is rounded, simplified, repaired or left out. The generator stops on a ring that isn't closed, a position outside the world, a region without components, or a repeated code. It doesn't detect self-intersections (the MeteoAlarm generator checks for them before packing, see [MeteoAlarm regions](#meteoalarm-regions)).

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

1. Gets the national feed from the shared cache. The key includes `WARNINGS_CACHE_VERSION`, the boundary format, the dataset's id and version, and (where present) a digest of the adapter's code and alias mappings. This separates region-code entries, updated polygon representations and alias changes from older cached feeds. Bump `WARNINGS_CACHE_VERSION` (or the dataset version) when the cached warning shape changes or parsing rules change which warnings are kept.
2. Drops ended and replaced warnings. If none of the rest has region codes, it reads no boundary files.
3. Looks up the place's regions, reading at most one tile.
4. Keeps a warning when a supplied polygon or one of its region codes contains the place, then removes duplicates. Codes and geometry never reach the response.

A `BoundariesUnavailableError` becomes the same 502 as a source that isn't responding, which the app shows as "Warnings unavailable".

### Irish counties

`metieWarnings` reads the `ie-counties` version from the manifest. The same [FIPS mapping](../packages/core/src/metie/counties.ts) supplies English names to the parser and identifies the GeoJSON features by `ENGLISH`. A mapping or geometry change requires a new dataset version. The cache key also includes the warning schema and binary format versions.

Keep the reviewed 2026-12-20 [source](sources.md) as a release asset named `counties.geojson` alongside `ie-counties_1.tar` on GitHub Release [`boundaries-ie-counties_1`](https://github.com/Mihuy1/vindy-weather/releases/tag/boundaries-ie-counties_1). The manifest records the live ArcGIS URL for provenance. Use the archived source bytes to reproduce version 1, since ArcGIS can return different bytes over time.

From a checkout pinned to version 1, download both assets and verify their SHA-256 digests against the manifest before packing. Compare the rebuilt archive with the downloaded copy, then run the standalone comparison.

```sh
release=https://github.com/Mihuy1/vindy-weather/releases/download/boundaries-ie-counties_1
downloads=$(mktemp -d)
pin="require('./packages/core/src/boundaries/manifest.json').datasets.find(d => d.id === 'ie-counties' && d.version === '1')"
source_sha=$(node -p "($pin).sources[0].sha256")
archive_sha=$(node -p "($pin).sha256")
curl -fL "$release/counties.geojson" -o "$downloads/counties.geojson" &&
  curl -fL "$release/ie-counties_1.tar" -o "$downloads/ie-counties_1.tar" &&
  printf '%s  %s\n' "$source_sha" "$downloads/counties.geojson" "$archive_sha" "$downloads/ie-counties_1.tar" | shasum -a 256 -c &&
  pnpm --filter @vindy/core generate:ie-counties "$downloads/counties.geojson" 2026-12-20 1 &&
  cmp "$downloads/ie-counties_1.tar" packages/core/boundary-cache/ie-counties_1.tar &&
  node packages/core/scripts/compare-ie-counties.ts "$downloads/counties.geojson"
```

The standalone comparison needs the pinned tar in the local archive cache. It verifies both hashes, then compares complete county sets from the runtime reader with a separate FIPS list and a vertical ray test on the source. Half-microdegree integer units represent all source vertices and midpoints exactly. At Ireland’s extent the cross products fit within the safe integer range. The run covers a 0.02° grid including tile seams, every ring vertex and edge midpoint, and samples approximately 1, 10, 25, 50 and 100 metres along both normals to every nonzero edge, including small islands. It reports missed and extra memberships separately and fails on either. Ordinary tests use small local fixtures.

For a new release, check the tag first and pass the new retrieval date and unused version to the generator. Inspect geometry validity and any differences before approval. Include both SHA-256 digests, the credit, [licence](https://creativecommons.org/licenses/by/4.0/) and full disclaimer from [Sources](sources.md) in the release notes. After approval, add the exact reviewed `counties.geojson` to the publish command printed by the generator. For version 1 the command takes both assets:

```sh
gh release create boundaries-ie-counties_1 \
  packages/core/boundary-cache/ie-counties_1.tar /path/to/reviewed/counties.geojson \
  --repo Mihuy1/vindy-weather --latest=false --title "Boundaries: ie-counties 1" \
  --notes-file release-notes.md
```

### MeteoAlarm regions

Region-code MeteoAlarm adapters read the `meteoalarm-regions` version from the manifest. Polygon-only countries (`EE`, `GB`, `LU`, `CH`, `LI`, `SI`, `LV`, `UA`, `AD`, `IS`, `IL`) have no `boundaries` dataset and never read tiles.

`packages/core/scripts/generate-meteoalarm.ts` packs local reviewed copies of all five source files (`MeteoAlarm_Geocodes_2026_11_13.json`, `MeteoAlarm_Geocodes-Aliases_2026_11_13.csv`, and OpenStreetMap outlines for Monaco → `FR029`, San Marino → `IT008` and Vatican City → `IT012`), pins all five URLs, retrieval dates and SHA-256 digests in the manifest, and writes only the 1,388 land region codes and 588 aliases into `packages/core/src/meteoalarm/region-codes.ts` (no geometry in the bundle). The shared feed cache key includes the manifest dataset version and a deterministic CRC-32 digest of the code and alias tables (`mappingsVersion`), while staying shared across neighbouring countries on the same feed (`FR`/`MC`, `IT`/`SM`/`VA`, and `CH`/`LI` on the polygon-only Swiss feed).

Before packing, the generator runs an exact-arithmetic self-intersection and ring-topology check (conservative floating-point filter falling back to exact scaled `BigInt` orientation) across every component. It verifies every invalid component against the reviewed list of 19 self-intersecting components in 17 regions (pinned by code, component index and coordinate SHA-256) and stops generation if any new or modified invalid shape appears. To accept a new case, review it with even-odd containment, then add its code, component index, coordinate SHA-256 (both in the error) and reason to `REVIEWED_SELF_INTERSECTIONS` in the generator and run it again. The comparison samples around every listed component. Known self-intersections are preserved unchanged and evaluated with even-odd containment.

Keep the five reviewed source files as release assets on `boundaries-meteoalarm-regions_1`, beside the archive. The pinned URLs record provenance, but the OpenStreetMap outlines and GitLab's `master` branch can change, so only the archived bytes are sure to reproduce version 1. Both scripts expect these names in the source folder:

| Release asset | Source |
| --- | --- |
| `geocodes.json` | `MeteoAlarm_Geocodes_2026_11_13.json` |
| `aliases.csv` | `MeteoAlarm_Geocodes-Aliases_2026_11_13.csv` |
| `osm-1124039.geojson` | OpenStreetMap outline of Monaco |
| `osm-54624.geojson` | OpenStreetMap outline of San Marino |
| `osm-36989.geojson` | OpenStreetMap outline of Vatican City |

From a checkout pinned to version 1, download and verify the release, rebuild the archive, then run the comparison:

```sh
release=https://github.com/Mihuy1/vindy-weather/releases/download/boundaries-meteoalarm-regions_1
downloads=$(mktemp -d)
curl -fL --remote-name-all --output-dir "$downloads" \
  "$release"/{geocodes.json,aliases.csv,osm-1124039.geojson,osm-54624.geojson,osm-36989.geojson,meteoalarm-regions_1.tar} &&
  node -p '
    const pin = require("./packages/core/src/boundaries/manifest.json").datasets.find((d) => d.id === "meteoalarm-regions" && d.version === "1");
    const files = ["geocodes.json", "aliases.csv", "osm-1124039.geojson", "osm-54624.geojson", "osm-36989.geojson"];
    [...files.map((file, i) => `${pin.sources[i].sha256}  ${file}`), `${pin.sha256}  meteoalarm-regions_1.tar`].join("\n")
  ' > "$downloads/sums" &&
  (cd "$downloads" && shasum -a 256 -c sums) &&
  pnpm --filter @vindy/core generate:meteoalarm --source-dir "$downloads" --retrieved 2026-12-20 --version 1 &&
  cmp "$downloads/meteoalarm-regions_1.tar" packages/core/boundary-cache/meteoalarm-regions_1.tar &&
  node packages/core/scripts/compare-meteoalarm.ts "$downloads"
```

The comparison reads the pinned archive from `packages/core/boundary-cache/`, where the generator writes it. It runs in gentle mode by default (estimated at roughly 25 minutes) and takes about 12 minutes with `--fast` on 8 threads.

For a newer MeteoAlarm file, use an unused version and pass `--snapshot YYYY_MM_DD`, the date in the upstream file names. Without it, the manifest records the 2026_11_13 URLs beside the new checksums.

The publish command takes the archive and all five files:

```sh
sources=/path/to/meteoalarm-source
gh release create boundaries-meteoalarm-regions_1 \
  packages/core/boundary-cache/meteoalarm-regions_1.tar \
  "$sources"/{geocodes.json,aliases.csv,osm-1124039.geojson,osm-54624.geojson,osm-36989.geojson} \
  --repo Mihuy1/vindy-weather --latest=false --title "Boundaries: meteoalarm-regions 1" \
  --notes-file release-notes.md
```

The standalone comparison verifies all five source SHA-256 digests and the archive SHA-256 against the manifest, checks `METEOALARM_REGION_CODES` and `METEOALARM_ALIASES`, and compares the runtime tile lookup against an independent vertical-ray containment oracle using exact scaled decimal `BigInt` cross products (required because MeteoAlarm coordinates have up to 16 decimal places). Exact-edge queries and strict interior/exterior queries are tracked separately, reporting missed and extra memberships independently and failing on either.

## Packaging

The same preparation script packages the files for both deployments:

1. It takes each pinned archive from `packages/core/boundary-cache/`, outside all build output. If the archive isn't there or its SHA-256 is wrong, it downloads it from the manifest repository's GitHub Release.
2. It checks the SHA-256, then that the archive holds exactly the index and the tiles the index lists, with matching sizes and checksums. Any other path, link or file is refused.
3. It stages the complete verified output beside the destination before replacing it. If promotion fails, it restores the previous output. A rollback leaves only the pinned files, and an output that is already right stays in place.

Any failure stops the build.

| | Cloudflare | Self-hosted |
| --- | --- | --- |
| Runs in | Wrangler's custom build (`build.command` in `wrangler.jsonc`), for `wrangler deploy` and `wrangler dev`. It needs the web build first and fails without it | The `boundaries` stage of the `Dockerfile`. Without Docker, run `pnpm --filter @vindy/api boundaries:prepare` |
| Output | `apps/web/dist/boundaries/` | `apps/api/boundaries/` |
| Read through | The `ASSETS` binding | The local filesystem |
| Reuse | `packages/core/boundary-cache/` | The same folder when the host has it, then Docker's layer cache |

Neither deployment contacts GitHub after it's built. Both return 404 on `/boundaries/*`, including when the Node server runs from a checkout with the Worker's boundary files in the web build. The web build creates the offline cache list before the files exist and includes only JS, CSS, HTML and SVG.

An archive is an uncompressed tar with sorted paths and no timestamps, so the same source gives the same SHA-256 on any machine. Compressed output can differ between Node versions and platforms.

`pnpm --filter @vindy/api worker:check` dry-runs the Worker bundle with `wrangler.check.jsonc`. It needs neither a web build nor any release archives. A dry run with the deploy configuration still packages and verifies every pinned archive.

Wrangler's custom build replaces its own file watcher, so `watch_dir` lists every source folder the Worker is bundled from. Add new ones there.

### Release a dataset

1. Choose an unused version. Before packing, check the release repository for the tag `boundaries-{id}_{version}`. For example, run `git ls-remote --exit-code --tags <repository-url> refs/tags/boundaries-<id>_<version>`. Exit status 2 confirms that the tag is absent. If the tag exists, choose another version or use the existing release for a rollback.
2. Pack the reviewed source, a GeoJSON file with one feature per region:

   ```sh
   pnpm --filter @vindy/core boundaries:pack --id <id> --version <version> \
     --source <absolute path> --source-url <url> --retrieved <YYYY-MM-DD> --code-property <property>
   ```

   This writes `{id}_{version}.tar` to the cache and pins it in the manifest. IDs and versions use lowercase letters and digits, with dots and hyphens between them. The underscore separates the two in archive names and release tags. The manifest holds one pin per dataset and at least one source per pin. Each source records its HTTP(S) URL, retrieval date as `YYYY-MM-DD` and SHA-256.

   For custom region codes or multiple sources, call `packAndPinBoundaryRelease({ dataset, regions, sources, tilesPerDegree? }, { manifestPath, cacheDir })` from `boundary-releases.ts`. Pass the reviewed regions and hashes of the original source bytes. The function verifies the packed archive, applies the version guards, writes the archive and pin, and prints the publish command.

   Packing refuses different contents for the same version if that version is still pinned or cached locally. An older version missing from both places can only be caught by checking the public tags before packing.
3. Review the source, the archive and the manifest diff. Anyone with the same source file can run the same command and compare the SHA-256.
4. After approval, write the release notes with source credits, licence links, applicable source disclaimers and the archive SHA-256. Publish the archive with the `gh release create` command the script prints. Add the reviewed source files to the same release, as shown above for Irish counties and MeteoAlarm regions.
5. Delete the local archive and run `pnpm --filter @vindy/api boundaries:prepare` to check the published copy. Then merge the pin.

Published releases are permanent. Keep the archives for rollback and the reviewed source assets for reproduction. Until the release is published, a build needs the archive in its local cache.

A feed adapter should take its dataset version from the manifest, so that changing the pin also changes the files it reads and its cache key. Land the first adapter switch to tiles and the dataset's first pin together.

### Roll back

Revert the pin change, then build and deploy as usual. The earlier archive comes from the cache or its GitHub Release. Revert any accompanying region mappings or adapter changes together with the pin, including the first switch to tiles.

### Weekly source check

The `Boundary source check` workflow (`.github/workflows/boundary-source-check.yml`) runs weekly and on manual dispatch. It runs `node packages/core/scripts/check-boundary-sources.ts` with `contents: read` and `issues: write`.

- **What it watches:**
  - MeteoAlarm: lists the GitLab project to find newer `MeteoAlarm_Geocodes_YYYY_MM_DD.json` or `MeteoAlarm_Geocodes-Aliases_YYYY_MM_DD.csv` files, flags any unrecognised geocode or alias data file, and checks the pinned files' SHA-256 through HEAD metadata.
  - Ireland: downloads the reviewed `counties.geojson` from the pinned release and the live ArcGIS GeoJSON, then compares county names and normalised geometry so reordered features, properties, components, holes or ring directions do not trigger an alert.
  - OpenStreetMap outlines for Monaco, San Marino and Vatican City are left out, because small edits there would cause noise.
- **What an issue means:** Upstream differs from the pinned dataset. The issue lists the changed files or counties, links, a fingerprint per source and the next steps. Only issues created by `github-actions[bot]` are matched, and updates replace only the block between the bot's start and end markers so notes added outside them stay intact.
- **What to do:** Follow the steps above for the changed dataset. Run the comparison by hand before publishing a new release and merging the new pin.
- **Silencing:** Closing the issue silences each source's exact detected state. A later change opens a new issue. An open issue with an older fingerprint is updated instead of opening another, keeping the other source's existing section if that source failed during the run.
- **Failures and schedule:** Download errors, timeouts, missing pinned files, missing pagination headers or unexpected responses fail the run. If one source fails, the other's change is still reported before the run fails. GitHub pauses scheduled workflows in public repositories after 60 days without repository activity; run it manually or push a commit to resume.
- **Local dry run:** Run `node packages/core/scripts/check-boundary-sources.ts --dry-run` to print what would be opened without calling the GitHub issues API.

### Checks

- The preparation tests cover a clean build, reuse without a network, corruption, unsafe archives and rollback.
- `packages/core/scripts/boundary-comparison.test.ts` compares the real tile lookup against an independent vertical-ray containment check on the Donegal and MeteoAlarm fixtures: a small island, border sides, an exact edge and extreme bounding-box vertex, a hole, an overlap, and tile seams, including one at a negative longitude (checking that the negative-longitude lookup reads `ie-counties/1/109_-17.bin`).
- `packages/core/scripts/check-boundary-sources.test.ts` covers unchanged, changed and failed checks, unexpected MeteoAlarm filenames, reordered Irish data, bot-only issue matching, partial failures preserving the other source's section and human notes, and issue deduplication without network access.
- Full source comparisons (`compare-ie-counties.ts` and `compare-meteoalarm.ts`) are run by hand, not in CI. Run them before publishing new boundary data and after changing the tile format, generator, lookup, containment rules or region mappings.
- By default, both scripts run gently: at most 4 threads, never more than half the cores, at low process priority. Pass `--fast` for up to 8 threads at normal priority (for example, `node packages/core/scripts/compare-meteoalarm.ts --fast "$downloads"`). MeteoAlarm takes roughly 25 minutes in gentle mode (estimate) and about 12 minutes with `--fast` on 8 threads. Both scripts print the mode and thread count when they start and reject unknown options.
- `pnpm build && pnpm --filter @vindy/api boundaries:check` packages a small archive of four Donegal islands with the Worker's real configuration, then sends the same warning requests to Node and to a local Worker. It does this for version 2 and again after rolling back to version 1.
- The `Boundary packaging` workflow runs that check, packages the pinned releases, and builds the Docker image with the representative Irish archive beside the other pinned releases, then queries it with no network. It runs only when packaging, boundary or dependency files change.

The `boundaries:check` and packaging checks run in Cloudflare's local runtime, not on Cloudflare. The next section covers a real deployment.

### Measured on Cloudflare

Measured on 2026-12-20 on a temporary Worker with both datasets at version 1, then deleted. CPU times come from `wrangler tail`, in whole milliseconds, one request at a time.

| Request | Logged | Median | 95th percentile | Highest |
| --- | --- | --- | --- | --- |
| Lookup in the largest tiles, index read again | 30 | 5 ms | 15 ms | 17 ms |
| Lookup in the largest tiles, index in memory | 25 | 3 ms | 9 ms | 14 ms |
| Warnings route, feed not cached | 29 | 3 ms | 12 ms | 30 ms (Finland) |
| Warnings route, feed cached | 56 | 1 ms | 8 ms | 14 ms (Finland) |

- The free plan allows 10 ms of CPU per request. Most requests stay below it, but some go over. None was stopped, in these runs or with 24 requests at once. That doesn't guarantee Cloudflare will always allow it.
- The slowest requests read Finland's 700 KB feed, not boundary files. An earlier, partly logged run reached 74 ms for it.
- Warnings in 31 countries matched Node. So did 23 direct lookups, including tile seams, shared borders, a vertex, an overlap and a small state.
- `/boundaries/*` returned 404, and the Cache API worked on `workers.dev`.
- Memory wasn't measured. No request was stopped for using too much. A lookup reads the index (37 KB at most) and one tile (825 KB at most).
- The log missed 16 of 194 requests. Few countries had active warnings, so the direct lookups cover the largest tiles.

Repeat this before deploying a larger dataset or a change to the lookup. Deploy under a different Worker name with `CONTACT` set to a placeholder URL and `NOMINATIM_URL` empty, follow it with `wrangler tail --format json`, and delete it afterwards. Send requests one at a time, because the log drops events under load.

## Reuse for Spain's municipality forecasts

[#127](https://github.com/Mihuy1/vindy-weather/issues/127) can use the generator, format, reader and lookup with its own dataset id, version and region codes. The two features share code, not files: each has its own index, releases and version, and either can ship first.

- **Matching rules stay with the caller.** Warnings use every match. Municipality forecasts can treat more than one match as ambiguous. `requiredCodes` is optional and only warnings need it.
- **Tile size is per dataset.** Pass `tilesPerDegree: 4` for 0.25° tiles.
- **Encoding differs from #127's plan.** Version 1 stores plain 64-bit coordinates, because MeteoAlarm's source has more than six decimals. Each point takes 16 bytes, twice the size of a pair of 32-bit integers. Budget for that difference before using this format for Spain. The delta-encoded microdegrees #127 describes would be a new format version.

## Measurements

Measured on 2026-12-20 with Node 26 on a laptop. They don't predict Cloudflare CPU time.

### Irish counties (`ie-counties` version 1)

Using all 26 counties from the [Tailte Éireann source](sources.md) and no rounding beyond the six decimals requested from it:

- 73 tiles and one index, 16.4 MB uncompressed. The largest tile is 470,176 bytes.
- A lookup in the largest tile took 1.15 ms (median) and 1.27 ms (95th percentile), including its checksum, with the file already in memory.
- The standalone version 1 comparison found zero missed and zero extra memberships across 1,570,655 queries. It checked 75,551 grid points, 124,597 vertices, 124,597 midpoints and 1,245,910 offsets. Six zero-length edges retain their repeated vertices and have no normal to sample.

### MeteoAlarm regions (`meteoalarm-regions` version 1)

Using all 1,388 land regions across 24 countries (2,624 components, 83 holes, 19 reviewed self-intersecting components in 17 regions) plus the OpenStreetMap outlines for Monaco, San Marino and Vatican City, and 588 aliases:

- 1,973 tiles (65,617,261 bytes) and one index (37,134 bytes), 67,150,848 bytes uncompressed tar archive. The largest tile is `110_51.bin` at 825,320 bytes.
- A lookup in the largest tile took 1.96 ms (median) and 3.94 ms (95th percentile), including its checksum, with the file already in memory.
- The standalone version 1 comparison found zero missed and zero extra memberships across 5,942,457 queries (4,746,240 strict interior/exterior queries and 1,196,217 exact-edge queries): 230,800 grid points, 10,440 tile-seam points, 916,638 vertices, 916,634 midpoints, 3,534,068 edge-normal offsets, 83 hole interior points, 2,624 component interior points and 331,170 dense samples around all 19 self-intersecting components. Four zero-length edges (`CZ04211` and `CZ06216`) retain their repeated vertices and have no normal to sample.
