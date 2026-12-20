import { pinRepresentativeArchive } from "./representative.ts";

const [version, manifest, cache] = process.argv.slice(2);
if (!version || !manifest || !cache) throw new Error("Usage: seed.ts <dataset version> <manifest file> <cache folder>");
await pinRepresentativeArchive(version, { manifest, cache });
