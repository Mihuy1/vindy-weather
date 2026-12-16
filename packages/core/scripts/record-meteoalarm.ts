import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { METEOALARM_COUNTRIES } from "../src/meteoalarm/countries.ts";
import { meteoalarmFeedUrl } from "../src/meteoalarm/warnings.ts";

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to MeteoAlarm in the User-Agent.");
  process.exit(1);
}

const known = [...new Set(METEOALARM_COUNTRIES.map(({ feed }) => feed))];
const feeds = process.argv.length > 2 ? process.argv.slice(2) : known;
const unknown = feeds.filter((feed) => !known.includes(feed));
if (unknown.length > 0) {
  console.error(`Not a MeteoAlarm feed in METEOALARM_COUNTRIES: ${unknown.join(", ")}`);
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/meteoalarm/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const [index, feed] of feeds.entries()) {
  if (index > 0) await sleep(5_000);
  const url = meteoalarmFeedUrl(feed);
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact), Accept: "*/*" } });
  const body = await response.text();
  const meta = {
    url,
    status: response.status,
    headers: {
      "content-type": response.headers.get("content-type"),
      "cache-control": response.headers.get("cache-control"),
      "last-modified": response.headers.get("last-modified"),
      etag: response.headers.get("etag"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}atom-${feed}.xml`, body);
  await writeFile(`${dir}atom-${feed}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${feed}: HTTP ${response.status}, ${body.length} bytes`);
}
