import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archiveName, parseManifest, prepareBoundaries } from "./boundary-releases.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    manifest: { type: "string", default: fileURLToPath(new URL("../src/boundaries/manifest.json", import.meta.url)) },
    cache: { type: "string", default: fileURLToPath(new URL("../boundary-cache", import.meta.url)) },
  },
});
const [outDir, ...rest] = positionals;
if (!outDir || rest.length > 0) throw new Error("Usage: prepare-boundaries.ts <output folder> [--manifest file] [--cache folder]");

if (process.env.SKIP_BOUNDARIES === "1") {
  console.warn("SKIP_BOUNDARIES is set: boundary files are not prepared, so don't deploy this build");
} else {
  const manifest = parseManifest(await readFile(values.manifest, "utf8"));
  await prepareBoundaries({ manifest, cacheDir: values.cache, outDir, fetch });
  console.log(`Boundary files ready in ${outDir}: ${manifest.datasets.map(archiveName).join(", ") || "no datasets pinned"}`);
}
