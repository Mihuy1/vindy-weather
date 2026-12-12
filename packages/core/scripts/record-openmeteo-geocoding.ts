import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { openMeteoGeocodingUrl, openMeteoPlaceUrl } from "../src/openmeteo/geocoding.ts";
import type { UiLanguage } from "../src/types.ts";

const QUERIES: Record<string, string> = {
  helsinki: "Helsinki",
  springfield: "Springfield",
  "no-matches": "zzznotaplacezzz",
};

const PLACES: Record<string, { id: string; language: UiLanguage }> = {
  "prague.fi": { id: "3067696", language: "fi" },
  "prague.sv": { id: "3067696", language: "sv" },
  "not-found": { id: "999999999", language: "en" },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to Open-Meteo in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/openmeteo-geocoding/", import.meta.url));
await mkdir(dir, { recursive: true });

async function record(name: string, url: string, extra: Record<string, string>) {
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact!) } });
  const body = await response.text();
  const meta = {
    ...extra,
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

for (const [name, query] of Object.entries(QUERIES)) {
  await record(name, openMeteoGeocodingUrl(query), { query });
}

for (const [name, { id, language }] of Object.entries(PLACES)) {
  await record(name, openMeteoPlaceUrl(id, language), { id, language });
}
