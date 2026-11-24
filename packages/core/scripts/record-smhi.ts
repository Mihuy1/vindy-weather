import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { smhiForecastUrl } from "../src/smhi/smhi.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  stockholm: { lat: 59.3293, lon: 18.0686 },
  helsinki: { lat: 60.1699, lon: 24.9384 },
  kiruna: { lat: 67.8558, lon: 20.2253 },
  svalbard: { lat: 78.2232, lon: 15.6267 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to SMHI in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/smhi/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const url = smhiForecastUrl(coordinates);
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact) } });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: { "cache-control": response.headers.get("cache-control") },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.body.txt`, body);
  await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}
