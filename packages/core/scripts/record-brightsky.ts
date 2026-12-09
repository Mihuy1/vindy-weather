import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { brightSkySourcesUrl, brightSkyWeatherUrl } from "../src/dwd/dwd.ts";
import { parseBrightSkySources } from "../src/dwd/parse.ts";
import { roundCoordinates, userAgent } from "../src/etiquette.ts";
import type { Coordinates } from "../src/types.ts";

const PLACES: Record<string, Coordinates> = {
  helgoland: { lat: 54.1823, lon: 7.8857 },
  "north-atlantic": { lat: 30, lon: -40 },
};

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to Bright Sky in the User-Agent.");
  process.exit(1);
}

const headers = { "User-Agent": userAgent(contact), Accept: "application/json" };

const dir = fileURLToPath(new URL("../fixtures/brightsky/", import.meta.url));
await mkdir(dir, { recursive: true });

async function record(name: string, coordinates: Coordinates, url: string): Promise<string | undefined> {
  const response = await fetch(url, { headers });
  const body = await response.text();
  const meta = {
    coordinates,
    url,
    status: response.status,
    headers: {
      "cache-control": response.headers.get("cache-control"),
      expires: response.headers.get("expires"),
      "last-modified": response.headers.get("last-modified"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${name}.json`, body);
  await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
  return response.ok ? body : undefined;
}

for (const [name, coordinates] of Object.entries(PLACES)) {
  const rounded = roundCoordinates(coordinates);
  const sources = await record(`${name}.sources`, rounded, brightSkySourcesUrl(rounded));
  const sourceId = sources === undefined ? undefined : parseBrightSkySources(sources, new Date());
  if (sourceId !== undefined) {
    await record(`${name}.weather`, rounded, brightSkyWeatherUrl(sourceId, new Date()));
  }
}
