import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import source from "../../../../packages/core/fixtures/boundaries/donegal-islands.source.json" with { type: "json" };
import type { RegionBoundary } from "../../../../packages/core/scripts/boundary-files.ts";
import {
  archiveName,
  createBoundaryRelease,
  type BoundaryManifest,
} from "../../../../packages/core/scripts/boundary-releases.ts";

const ISLAND_LEFT_OUT_OF_VERSION_1 = 1;

export async function pinRepresentativeArchive(version: string, { manifest, cache }: { manifest: string; cache: string }) {
  const fixture = new URL("../../../../packages/core/fixtures/boundaries/donegal-islands.geojson", import.meta.url);
  const { features } = JSON.parse(await readFile(fixture, "utf8")) as {
    features: [{ geometry: { coordinates: RegionBoundary["components"] } }];
  };
  const components = features[0].geometry.coordinates;
  const { archive, pin } = createBoundaryRelease({
    dataset: { id: "ie-counties", version },
    regions: [
      {
        code: "EI06",
        components: version === "1" ? components.toSpliced(ISLAND_LEFT_OUT_OF_VERSION_1, 1) : components,
      },
    ],
    sources: [source],
  });
  const pinned: BoundaryManifest = { repository: "example/not-published", datasets: [pin] };
  await mkdir(cache, { recursive: true });
  await writeFile(path.join(cache, archiveName(pin)), archive);
  await writeFile(manifest, JSON.stringify(pinned, null, 2));
}
