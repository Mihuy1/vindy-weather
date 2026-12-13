import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { METIE_WARNINGS_URL } from "../src/metie/warnings.ts";

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to Met Éireann in the User-Agent.");
  process.exit(1);
}

const name = process.argv[2] ?? "feed";
const dir = fileURLToPath(new URL("../fixtures/metie-warnings/", import.meta.url));
await mkdir(dir, { recursive: true });

const response = await fetch(METIE_WARNINGS_URL, {
  headers: { "User-Agent": userAgent(contact), Accept: "application/json" },
});
const body = await response.text();
const meta = {
  url: METIE_WARNINGS_URL,
  status: response.status,
  headers: {
    "cache-control": response.headers.get("cache-control"),
    "last-modified": response.headers.get("last-modified"),
    etag: response.headers.get("etag"),
  },
  recordedAt: new Date().toISOString(),
};
await writeFile(`${dir}${name}.json`, body);
await writeFile(`${dir}${name}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
console.log(`${name}: HTTP ${response.status}, ${body.length} bytes`);
