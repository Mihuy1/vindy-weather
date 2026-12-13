import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { metieForecastUrl } from "../src/metie/metie.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  dublin: { lat: 53.3498, lon: -6.2603 },
  "new-york": { lat: 40.7128, lon: -74.006 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error(
    "CONTACT is not set. Set it to your email address or a URL; it is sent to Met Éireann in the User-Agent.",
  );
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/metie/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const url = metieForecastUrl(coordinates);
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent(contact), Accept: "application/xml" },
  });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: {
      "content-type": response.headers.get("content-type"),
      "cache-control": response.headers.get("cache-control"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.xml`, body);
  await writeFile(`${dir}${name}.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
}
