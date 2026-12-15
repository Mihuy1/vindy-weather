import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { FMI_RADAR_URL } from "../src/fmi/radar.ts";

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to FMI in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/fmi-radar/", import.meta.url));
await mkdir(dir, { recursive: true });

const response = await fetch(FMI_RADAR_URL, {
  headers: { "User-Agent": userAgent(contact), Accept: "text/xml" },
});
const body = await response.text();
const meta = {
  url: FMI_RADAR_URL,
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
await writeFile(`${dir}capabilities.xml`, body);
await writeFile(`${dir}capabilities.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
console.log(`capabilities: HTTP ${response.status}, ${body.length} bytes`);
