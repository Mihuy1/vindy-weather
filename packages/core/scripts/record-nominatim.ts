import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { DEFAULT_NOMINATIM_URL, nominatimReverseUrl } from "../src/nominatim/nominatim.ts";
import type { Coordinates } from "../src/types.ts";

const REQUEST_DELAY_MS = 2_100;

const PLACES: Record<string, Coordinates> = {
  vallikallio: { lat: 60.226, lon: 24.816 },
  helsinki: { lat: 60.17, lon: 24.94 },
  utsjoki: { lat: 69.91, lon: 27.03 },
  "new-york": { lat: 40.71, lon: -74.01 },
  "baltic-sea": { lat: 55.5, lon: 17.0 },
  svalbard: { lat: 78.22, lon: 15.63 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to Nominatim in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/nominatim/", import.meta.url));
await mkdir(dir, { recursive: true });

const entries = Object.entries(PLACES);
for (let i = 0; i < entries.length; i++) {
  if (i > 0) await delay(REQUEST_DELAY_MS);
  const [name, coordinates] = entries[i]!;
  const url = nominatimReverseUrl(DEFAULT_NOMINATIM_URL, coordinates);
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact) } });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: {
      "content-type": response.headers.get("content-type"),
      "cache-control": response.headers.get("cache-control"),
      expires: response.headers.get("expires"),
      "last-modified": response.headers.get("last-modified"),
      etag: response.headers.get("etag"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.json`, body);
  await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}
