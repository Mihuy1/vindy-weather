import path from "node:path";
import { createLocalBoundaryReader } from "../../src/boundary-files-node.ts";
import { checkWarnings, createCheckApp } from "./app.ts";

const [version, dir = path.resolve(import.meta.dirname, "../../boundaries")] = process.argv.slice(2);
if (!version) throw new Error("Usage: node.ts <dataset version> [boundary folder]");
const app = createCheckApp(createLocalBoundaryReader(dir), version);
await checkWarnings(version, async (url) => app.request(url));
