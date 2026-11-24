import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { metnoForecastUrl } from "../src/metno/metno.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  oslo: { lat: 59.9139, lon: 10.7522 },
  tromso: { lat: 69.6492, lon: 18.9553 },
  helsinki: { lat: 60.1699, lon: 24.9384 },
  "new-york": { lat: 40.7128, lon: -74.006 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to MET Norway in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/metno/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const url = metnoForecastUrl(coordinates);
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact) } });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: {
      expires: response.headers.get("expires"),
      "last-modified": response.headers.get("last-modified"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.json`, body);
  await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}
