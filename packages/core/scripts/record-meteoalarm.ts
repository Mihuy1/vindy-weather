import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { userAgent } from "../src/etiquette.ts";
import { METEOALARM_COUNTRIES } from "../src/meteoalarm/countries.ts";
import { meteoalarmFeedUrl } from "../src/meteoalarm/warnings.ts";

const contact = process.env.CONTACT?.trim();
if (!contact) {
  console.error("CONTACT is not set. Set it to your email address or a URL; it is sent to MeteoAlarm in the User-Agent.");
  process.exit(1);
}

const dir = fileURLToPath(new URL("../fixtures/meteoalarm/", import.meta.url));
await mkdir(dir, { recursive: true });

for (const { feed } of METEOALARM_COUNTRIES) {
  const url = meteoalarmFeedUrl(feed);
  const response = await fetch(url, { headers: { "User-Agent": userAgent(contact), Accept: "application/json" } });
  const body = await response.text();
  const meta = {
    url,
    status: response.status,
    headers: {
      "cache-control": response.headers.get("cache-control"),
      "last-modified": response.headers.get("last-modified"),
      etag: response.headers.get("etag"),
    },
    recordedAt: new Date().toISOString(),
  };
  await writeFile(`${dir}${feed}.json`, body);
  await writeFile(`${dir}${feed}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`${feed}: HTTP ${response.status}, ${body.length} bytes`);
}
