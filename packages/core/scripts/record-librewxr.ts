import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { LIBREWXR_RADAR_URL } from "../src/librewxr/librewxr.ts";

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to LibreWXR in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/librewxr/", import.meta.url));
await mkdir(dir, { recursive: true });

const response = await fetch(LIBREWXR_RADAR_URL, {
  headers: { "User-Agent": userAgent(contact), Accept: "application/json" },
});
const body = await response.text();
const meta = {
  url: LIBREWXR_RADAR_URL,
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
await writeFile(`${dir}weather-maps.json`, body);
await writeFile(`${dir}weather-maps.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
console.log(`weather-maps: HTTP ${response.status}, ${body.length} bytes`);
