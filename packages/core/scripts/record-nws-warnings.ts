import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { nwsWarningsUrl } from "../src/nws/warnings.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  annapolis: { lat: 38.9784, lon: -76.4922 },
  boston: { lat: 42.3601, lon: -71.0589 },
  "chesapeake-bay": { lat: 37.5, lon: -76.1 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to NWS in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/nws-warnings/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const url = nwsWarningsUrl(coordinates);
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact), Accept: "application/geo+json" } });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: {
      "cache-control": response.headers.get("cache-control"),
      expires: response.headers.get("expires"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.json`, body);
  await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}
