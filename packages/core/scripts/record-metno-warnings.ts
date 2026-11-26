import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { metnoAlertCapUrl, metnoWarningsUrl } from "../src/metno/warnings.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  oslo: { lat: 59.9139, lon: 10.7522 },
  "coastal-waters": { lat: 60.9, lon: 4.65 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to MET Norway in the User-Agent.");
  process.exit(1);
}

const headers = { "User-Agent": userAgent(contact) };
const dir = fileURLToPath(new URL("../fixtures/metno-warnings/", import.meta.url));
await mkdir(`${dir}cap/`, { recursive: true });

for (const [name, coordinates] of Object.entries(PLACES)) {
  const url = metnoWarningsUrl(coordinates);
  const response = await fetch(url, { headers });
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

  const { features } = JSON.parse(body) as { features: { properties: { id: string } }[] };
  for (const { properties } of features) {
    const capResponse = await fetch(metnoAlertCapUrl(properties.id), { headers });
    const cap = await capResponse.text();
    await writeFile(`${dir}cap/${properties.id}.xml`, cap);
    console.log(`  CAP ${properties.id}: HTTP ${capResponse.status}, ${cap.length} bytes`);
  }
}
