import { readFileSync } from "node:fs";
import { describe, test } from "vitest";
import { parseBrightSkyForecast } from "./dwd/parse.ts";
import { parseFmiForecast } from "./fmi/parse.ts";
import { parseFmiRadar } from "./fmi/radar-parse.ts";
import { parseFmiWarnings } from "./fmi/warnings-parse.ts";
import { DEFAULT_METEOALARM_MAPPINGS, resolveMeteoalarmRegionCodes } from "./meteoalarm/region-lookup.ts";
import { METEOALARM_COUNTRIES } from "./meteoalarm/countries.ts";
import { parseMeteoalarmWarnings } from "./meteoalarm/warnings-parse.ts";
import { parseMetieForecast } from "./metie/parse.ts";
import { parseMetieWarnings } from "./metie/warnings-parse.ts";
import { parseMetnoForecast } from "./metno/parse.ts";
import { parseNwsForecast } from "./nws/parse.ts";
import { parseOpenMeteoForecast } from "./openmeteo/parse.ts";
import { parseSmhiForecast } from "./smhi/parse.ts";
import { parseSmhiWarnings } from "./smhi/warnings-parse.ts";
import { warningsAt } from "./warnings.ts";

const fixture = (path: string) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url), "utf8");

const helsinki = fixture("fmi/helsinki.xml");
const fmiRadarCapabilities = fixture("fmi-radar/capabilities.xml");
const fmiWarningsFeed = fixture("fmi-warnings/feed.xml");
const israel = METEOALARM_COUNTRIES.find((entry) => entry.country === "IL")!;
const franceFeed = fixture("meteoalarm/atom-france.xml");
const israelFeed = fixture(`meteoalarm/atom-${israel.feed}.xml`);
const metieNationwideFeed = fixture("metie-warnings/nationwide.json");
const dublin = fixture("metie/dublin.xml");
const kiruna = fixture("smhi/kiruna.body.txt");
const smhiWarningsFeed = fixture("smhi-warnings/edited.json");
const oslo = fixture("metno/oslo.json");
const sanJuanHourly = fixture("nws/san-juan.hourly.json");
const saoPaulo = fixture("openmeteo/sao-paulo.json");
const helgoland = fixture("brightsky/helgoland.weather.json");

const times = { fetchedAt: new Date(), expiresAt: new Date() };

describe("forecast parsers", () => {
  test("FMI", async ({ bench }) => {
    await bench("Helsinki", () => {
      parseFmiForecast(helsinki, { lat: 60.1699, lon: 24.9384 }, times);
    }).run();
  });

  test("SMHI", async ({ bench }) => {
    await bench("Kiruna", () => {
      parseSmhiForecast(kiruna, { lat: 67.8558, lon: 20.2253 }, times);
    }).run();
  });

  test("MET Norway", async ({ bench }) => {
    await bench("Oslo", () => {
      parseMetnoForecast(oslo, { lat: 59.9139, lon: 10.7522 }, times);
    }).run();
  });

  test("NWS", async ({ bench }) => {
    await bench("San Juan", () => {
      parseNwsForecast(sanJuanHourly, { lat: 18.4655, lon: -66.1057 }, times);
    }).run();
  });

  test("Open-Meteo", async ({ bench }) => {
    await bench("São Paulo", () => {
      parseOpenMeteoForecast(saoPaulo, { lat: -23.5505, lon: -46.6333 }, times);
    }).run();
  });

  test("DWD via Bright Sky", async ({ bench }) => {
    await bench("Helgoland", () => {
      parseBrightSkyForecast(helgoland, { lat: 54.1823, lon: 7.8857 }, times);
    }).run();
  });

  test("Met Éireann", async ({ bench }) => {
    await bench("Dublin", () => {
      parseMetieForecast(dublin, { lat: 53.3498, lon: -6.2603 }, times);
    }).run();
  });
});

describe("warnings parsers", () => {
  test("FMI", async ({ bench }) => {
    await bench("national feed", () => {
      parseFmiWarnings(fmiWarningsFeed);
    }).run();
  });

  test("MeteoAlarm", async ({ bench }) => {
    const now = new Date("2026-12-16T14:12:46Z");
    const montpellierRegions = new Set(["FR020"]);
    await bench("France Atom feed, filtered for Montpellier with region lookup excluded", () => {
      warningsAt(
        parseMeteoalarmWarnings(franceFeed, {
          now,
          aliases: DEFAULT_METEOALARM_MAPPINGS.aliases,
          regionCodes: (geocodes) => resolveMeteoalarmRegionCodes(geocodes, DEFAULT_METEOALARM_MAPPINGS),
        }).warnings,
        { lat: 43.61, lon: 3.88 },
        now,
        "en",
        montpellierRegions,
      );
    }).run();
    await bench("Israel Atom feed, with warningsAt for Tel Aviv", () => {
      warningsAt(parseMeteoalarmWarnings(israelFeed, { now, ...israel }).warnings, { lat: 32.0853, lon: 34.7818 }, now);
    }).run();
  });

  test("SMHI", async ({ bench }) => {
    await bench("national feed", () => {
      parseSmhiWarnings(smhiWarningsFeed);
    }).run();
  });

  test("Met Éireann", async ({ bench }) => {
    const now = new Date("2020-06-10T19:00:00Z");
    const belfastCounties = new Set<string>();
    await bench("nationwide warning, filtered for Belfast with county lookup excluded", () => {
      warningsAt(parseMetieWarnings(metieNationwideFeed), { lat: 54.5973, lon: -5.9301 }, now, "en", belfastCounties);
    }).run();
  });
});

describe("radar parsers", () => {
  test("FMI", async ({ bench }) => {
    await bench("WMS capabilities", () => {
      parseFmiRadar(fmiRadarCapabilities, times);
    }).run();
  });
});
