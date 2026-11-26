import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { SMHI_WARNINGS_URL } from "../src/smhi/warnings.ts";

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to SMHI in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/smhi-warnings/", import.meta.url));
await mkdir(dir, { recursive: true });

const response = await fetch(SMHI_WARNINGS_URL, { headers: { "User-Agent": userAgent(contact) } });
const body = await response.text();
const meta = {
  url: SMHI_WARNINGS_URL,
  status: response.status,
  headers: {
    "cache-control": response.headers.get("cache-control"),
    "last-modified": response.headers.get("last-modified"),
    etag: response.headers.get("etag"),
  },
  recordedAt: new Date().toISOString(),
};
await writeFile(`${dir}feed.json`, body);
await writeFile(`${dir}feed.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
console.log(`feed: HTTP ${response.status}, ${body.length} bytes`);
