import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { unstable_startWorker } from "wrangler";
import { checkWarnings } from "./app.ts";
import { pinRepresentativeArchive } from "./representative.ts";

const run = promisify(execFile);
const api = path.resolve(import.meta.dirname, "../..");
const prepareScript = path.resolve(api, "../../packages/core/scripts/prepare-boundaries.ts");
const root = await mkdtemp(path.join(tmpdir(), "vindy-boundary-check-"));
const manifest = path.join(root, "manifest.json");
const cache = path.join(root, "cache");
const webDist = path.join(root, "dist");
const nodeDir = path.join(root, "boundaries");
const configPath = path.join(root, "wrangler.json");

async function checkNode(version: string): Promise<void> {
  await run("node", [prepareScript, nodeDir, "--manifest", manifest, "--cache", cache]);
  const { stdout } = await run("node", [path.join(import.meta.dirname, "node.ts"), version, nodeDir]);
  console.log(`Node\n${stdout.trimEnd()}`);
}

async function checkWorker(version: string): Promise<void> {
  const config = JSON.parse(await readFile(path.join(api, "wrangler.jsonc"), "utf8"));
  const [command, script, outDir] = config.build.command.split(" ");
  const distFromApi = path.join(config.assets.directory, "boundaries");
  if (command !== "node" || path.resolve(api, script) !== prepareScript || outDir !== distFromApi) {
    throw new Error(`Unexpected Wrangler build command: ${config.build.command}`);
  }
  config.main = path.join(import.meta.dirname, "worker.ts");
  config.vars = { BOUNDARY_VERSION: version };
  config.assets.directory = webDist;
  config.build.command = `node "${prepareScript}" "${webDist}/boundaries" --manifest "${manifest}" --cache "${cache}"`;
  await writeFile(configPath, JSON.stringify(config));

  const worker = await unstable_startWorker({
    config: configPath,
    dev: { server: { port: 0 }, inspector: false, watch: false, persist: false },
  });
  try {
    const url = await worker.url;
    console.log("Worker");
    await checkWarnings(version, (requestPath) => fetch(new URL(requestPath, url)));
    const page = await fetch(url);
    if (!(await page.text()).includes("<div id=\"root\">")) throw new Error("The Worker doesn't serve the web app");
    const index = await fetch(new URL(`/boundaries/ie-counties/${version}/index.bin`, url));
    if (index.status !== 404) throw new Error(`A browser can download boundary files: HTTP ${index.status}`);
  } finally {
    await worker.dispose();
  }
}

try {
  await cp(path.resolve(api, "../web/dist"), webDist, { recursive: true });
  if ((await readFile(path.join(webDist, "sw.js"), "utf8")).includes("boundaries/")) {
    throw new Error("The service worker precaches boundary files");
  }
  for (const version of ["2", "1"]) {
    await pinRepresentativeArchive(version, { manifest, cache });
    await checkNode(version);
    await checkWorker(version);
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("Node and the Worker agree on both versions, including after rolling back from 2 to 1");
