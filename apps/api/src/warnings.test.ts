import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCountySample } from "../../../packages/core/fixtures/boundaries/counties.ts";
import { readMeteoalarmSample } from "../../../packages/core/fixtures/boundaries/meteoalarm.ts";
import { WARNINGS_MAX_AGE } from "@vindy/core";
import { createApp, type ErrorBody, type WarningsResponse } from "./app.ts";
import { createMemoryCache } from "./cache.ts";

const config = { contact: "test@example.com" };
const dir = new URL("../../../packages/core/fixtures/fmi-warnings/", import.meta.url);
const FEED = readFileSync(new URL("feed.xml", dir), "utf8");
const RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("feed.json", dir), "utf8")) as { recordedAt: string }).recordedAt,
);

const smhiDir = new URL("../../../packages/core/fixtures/smhi-warnings/", import.meta.url);
const SMHI_FEED = readFileSync(new URL("edited.json", smhiDir), "utf8");

const meteoalarmDir = new URL("../../../packages/core/fixtures/meteoalarm/", import.meta.url);
const ESTONIA_FEED = readFileSync(new URL("atom-estonia.xml", meteoalarmDir), "utf8");
const ESTONIA_RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("atom-estonia.meta.json", meteoalarmDir), "utf8")) as { recordedAt: string }).recordedAt,
);

const metieDir = new URL("../../../packages/core/fixtures/metie-warnings/", import.meta.url);
const CORK_KERRY_FEED = readFileSync(new URL("cork-kerry.json", metieDir), "utf8");
const CORK_KERRY_AT = new Date("2025-12-06T05:55:11Z");

const YLIVIESKA = { country: "FI", lat: "64.0722", lon: "24.5336" };
const PORI = { country: "FI", lat: "61.4851", lon: "21.7974" };

function upstream(respond: () => Response | Promise<Response> = () => new Response(FEED, { status: 200 })) {
  const calls: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    calls.push(String(input));
    return respond();
  };
  return { fetch, calls };
}

function clock(start = RECORDED_AT) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

function warningsPath(query: Record<string, string>): string {
  return `/api/warnings?${new URLSearchParams(query)}`;
}

async function getWarnings(query: Record<string, string>, fetch = upstream().fetch) {
  return createApp({ config, fetch, now: () => RECORDED_AT }).request(warningsPath(query));
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/warnings: query validation", () => {
  it.each([
    ["no country", { lat: YLIVIESKA.lat, lon: YLIVIESKA.lon }],
    ["a three-letter country", { ...YLIVIESKA, country: "FIN" }],
    ["lat above 90", { ...YLIVIESKA, lat: "90.1" }],
    ["an unknown lang", { ...YLIVIESKA, lang: "de" }],
  ])("rejects %s with 400 without calling the source", async (_case, query) => {
    const { fetch, calls } = upstream();
    const res = await getWarnings(query, fetch);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/^Invalid query/) });
    expect(calls).toEqual([]);
  });
});

describe("GET /api/warnings: countries", () => {
  it.each(["RU"])(
    "returns no warnings and calls no source for %s, which has no warnings source",
    async (country) => {
      const { fetch, calls } = upstream();
      const res = await getWarnings({ country, lat: "55.7558", lon: "37.6173" }, fetch);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ warnings: [] });
      expect(calls).toEqual([]);
    },
  );

  it("asks the warnings source of the place's country, whatever the coordinates", async () => {
    const { fetch, calls } = upstream();
    const res = await getWarnings({ ...YLIVIESKA, country: "fi" }, fetch);
    expect(res.status).toBe(200);
    expect(calls).toEqual(["https://alerts.fmi.fi/cap/feed/atom_en-GB.xml"]);
  });
});

describe("GET /api/warnings: FMI", () => {
  it("returns the FMI warning whose area contains a Finnish place", async () => {
    const res = await getWarnings(YLIVIESKA);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      source: "fmi",
      fetchedAt: RECORDED_AT.toISOString(),
      warnings: [
        {
          id: "urn:oid:2.49.0.1.246.0.0.2026.28490849.47319883865070637693896504865793868268",
          replaces: [
            "urn:oid:2.49.0.1.246.0.0.2026.28481191.47319883865070637693896504865793868268",
            "urn:oid:2.49.0.1.246.0.0.2026.28470541.47319883865070637693896504865793868268",
          ],
          event: "Traffic weather warning",
          level: "yellow",
          onset: "2026-11-28T09:00:00.000Z",
          ends: "2026-11-28T22:00:00.000Z",
          issued: "2026-11-26T18:07:29.000Z",
          area: "Ylivieska",
          description:
            "Traffic weather warning: From Saturday noon to the night between Saturday and Sunday, probability for bad road conditions is 20% because of freezing drizzle and rising temperature.",
          web: "https://en.ilmatieteenlaitos.fi/warnings",
        },
      ],
    } satisfies WarningsResponse);
  });

  it("answers in Finnish and English for the same place from one upstream FMI fetch", async () => {
    const { fetch, calls } = upstream();
    const app = createApp({ config, fetch, now: () => RECORDED_AT });
    const kaskinen = { country: "FI", lat: "62.3844", lon: "21.2231" };

    const fiRes = await app.request(warningsPath({ ...kaskinen, lang: "fi" }));
    const enRes = await app.request(warningsPath({ ...kaskinen, lang: "en" }));
    expect([fiRes.status, enRes.status]).toEqual([200, 200]);

    const fi = (await fiRes.json()) as WarningsResponse;
    const en = (await enRes.json()) as WarningsResponse;
    expect(fi.warnings.map((w) => [w.event, w.area, w.web])).toEqual([
      ["Liikennesää", "Pohjanmaa", "https://www.ilmatieteenlaitos.fi/varoitukset"],
    ]);
    expect(en.warnings.map((w) => [w.event, w.area, w.web])).toEqual([
      ["Traffic weather warning", "Ostrobothnia", "https://en.ilmatieteenlaitos.fi/warnings"],
    ]);
    expect(calls).toHaveLength(1);
  });

  it("matches close points that share a 4-decimal rounding against the feed's polygons", async () => {
    const edited = FEED.replace(
      /(<areaDesc>Ylivieska<\/areaDesc>\s*<polygon>)[^<]+(<\/polygon>)/g,
      "$164.07222,24.5335 64.07222,24.5337 64.0721,24.5337 64.0721,24.5335 64.07222,24.5335$2",
    );
    expect(edited).not.toBe(FEED);
    const { fetch, calls } = upstream(() => new Response(edited, { status: 200 }));
    const app = createApp({ config, fetch, now: () => RECORDED_AT });

    const inside = (await (await app.request(warningsPath({ country: "FI", lat: "64.07221", lon: "24.5336" }))).json()) as WarningsResponse;
    const outside = (await (await app.request(warningsPath({ country: "FI", lat: "64.07224", lon: "24.5336" }))).json()) as WarningsResponse;

    expect(inside.warnings.map((w) => w.area)).toEqual(["Ylivieska"]);
    expect(outside.warnings).toEqual([]);
    expect(calls).toHaveLength(1);
  });

});

describe("GET /api/warnings: SMHI", () => {
  const UPPSALA = { country: "SE", lat: "59.8586", lon: "17.6389" };

  function byUrl() {
    const calls: string[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      calls.push(String(input));
      return new Response(String(input).includes("smhi.se") ? SMHI_FEED : FEED, { status: 200 });
    };
    return { fetch, calls };
  }

  it("returns the SMHI warning whose area contains a Swedish place", async () => {
    const res = await getWarnings(UPPSALA, byUrl().fetch);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      source: "smhi",
      fetchedAt: RECORDED_AT.toISOString(),
      warnings: [
        {
          id: "10252",
          event: "Snow",
          level: "orange",
          onset: "2026-11-26T15:00:00.000Z",
          ends: "2026-11-27T12:00:00.000Z",
          issued: "2026-11-26T12:30:00.000Z",
          area: "Uppsala County",
          description: "20-30 cm of snow.",
          instruction: "Avoid unnecessary travel.",
          web: "https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories",
        },
      ],
    } satisfies WarningsResponse);
  });

  it("asks SMHI for Haparanda in Sweden and FMI for Tornio across the border in Finland", async () => {
    const { fetch, calls } = byUrl();
    const app = createApp({ config, fetch, now: () => RECORDED_AT });
    const haparanda = (await (await app.request(warningsPath({ country: "SE", lat: "65.8355", lon: "24.1368" }))).json()) as {
      source: string;
    };
    const tornio = (await (await app.request(warningsPath({ country: "FI", lat: "65.8481", lon: "24.1466" }))).json()) as {
      source: string;
    };
    expect([haparanda.source, tornio.source]).toEqual(["smhi", "fmi"]);
    expect(calls).toEqual([
      "https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json",
      "https://alerts.fmi.fi/cap/feed/atom_en-GB.xml",
    ]);
  });

});

describe("GET /api/warnings: MeteoAlarm", () => {
  const ELVA = { country: "EE", lat: "58.2225", lon: "26.4211" };
  const TALLINN = { country: "EE", lat: "59.437", lon: "24.7536" };

  it("gives a Monaco place Météo-France's Alpes-Maritimes warnings and shares one French feed fetch with Montpellier", async () => {
    const MONTPELLIER = { country: "FR", lat: "43.61", lon: "3.88" };
    const MONACO = { country: "MC", lat: "43.7384", lon: "7.4246" };
    const body = readFileSync(new URL("atom-france.xml", meteoalarmDir), "utf8")
      .replaceAll("FR825", "FR823")
      .replaceAll(">Var<", ">Alpes-Maritimes<");
    const { fetch, calls } = upstream(() => new Response(body));
    const { now, advance } = clock(new Date("2026-12-16T14:20:00Z"));
    const app = createApp({ config, fetch, now, readBoundaryFile: readMeteoalarmSample });

    const montpellier = (await (await app.request(warningsPath(MONTPELLIER))).json()) as WarningsResponse;
    advance(WARNINGS_MAX_AGE - 1);
    const monaco = (await (await app.request(warningsPath(MONACO))).json()) as WarningsResponse;

    expect(montpellier).toMatchObject({ source: "meteoalarm-fr" });
    expect(new Set(montpellier.warnings.map((w) => w.area))).toEqual(new Set(["Hérault"]));
    expect(monaco).toMatchObject({ source: "meteoalarm-mc" });
    expect(monaco.warnings.map((w) => [w.event, w.area])).toEqual([
      ["Moderate thunderstorm warning", "Alpes-Maritimes"],
      ["Moderate rain-flood warning", "Alpes-Maritimes"],
    ]);
    expect(calls).toEqual(["https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-france"]);
  });

  it("answers 502 for every place on the feed while a current land area can't be located, without caching it, and recovers once the feed is complete", async () => {
    const MONTPELLIER = { country: "FR", lat: "43.61", lon: "3.88" };
    const MONACO = { country: "MC", lat: "43.7384", lon: "7.4246" };
    const complete = readFileSync(new URL("atom-france.xml", meteoalarmDir), "utf8");
    let body = complete.replaceAll("FR813", "FR999");
    const { fetch, calls } = upstream(() => new Response(body));
    const app = createApp({
      config,
      fetch,
      now: () => new Date("2026-12-16T14:20:00Z"),
      readBoundaryFile: readMeteoalarmSample,
    });

    const failed = await app.request(warningsPath(MONTPELLIER));
    const alsoFailed = await app.request(warningsPath(MONACO));
    body = complete;
    const recovered = await app.request(warningsPath(MONTPELLIER));

    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: "Météo-France isn't responding", source: "meteoalarm-fr" } satisfies ErrorBody);
    expect(alsoFailed.status).toBe(502);
    expect(recovered.status).toBe(200);
    expect(((await recovered.json()) as WarningsResponse).warnings.map((w) => w.area)).toContain("Hérault");
    expect(calls).toHaveLength(3);
  });

  it.each([
    ["NL007", 200],
    ["NL999", 502],
  ])("re-resolves an area backed by a polygon when it expires before the paired %s code", async (code, status) => {
    const expiresAt = "2026-12-16T14:21:00.000Z";
    const body = readFileSync(new URL("atom-netherlands.xml", meteoalarmDir), "utf8")
      .replace(/<entry>[\s\S]*?<\/entry>/g, (entry) => {
        if (!entry.includes("<cap:areaDesc>IJsselmeer<")) return entry;
        return entry.includes("<cap:polygon>")
          ? entry.replace(/<cap:expires>[^<]+/, `<cap:expires>${expiresAt}`)
          : entry.replaceAll("NL810", code).replace(/<cap:expires>[^<]+/, "<cap:expires>2026-12-16T14:40:00Z");
      });
    const { now, advance } = clock(new Date("2026-12-16T14:20:00Z"));
    const { fetch, calls } = upstream(() => new Response(body));
    const app = createApp({ config, fetch, now, readBoundaryFile: readMeteoalarmSample });
    const lake = warningsPath({ country: "NL", lat: "52.75", lon: "5.4" });
    const groningen = warningsPath({ country: "NL", lat: "53.22", lon: "6.57" });

    const first = await app.request(lake);
    expect(first.status).toBe(200);
    const initial = await first.json();
    expect(initial).toMatchObject({
      warnings: [{ area: "IJsselmeer", ends: expiresAt, web: expect.stringContaining("?polygon=") }],
    });
    advance(30_000);
    expect((await app.request(lake)).status).toBe(200);
    expect(calls).toHaveLength(1);

    advance(90_000);
    const second = await app.request(groningen);
    expect(second.status).toBe(status);
    if (status === 502) {
      expect(await second.json()).toMatchObject({ source: "meteoalarm-nl" });
    } else {
      expect(await second.json()).toEqual({
        source: "meteoalarm-nl",
        fetchedAt: "2026-12-16T14:22:00.000Z",
        warnings: [expect.objectContaining({
          area: "IJsselmeer",
          ends: "2026-12-16T14:40:00.000Z",
          web: expect.stringContaining("?geocode="),
        })],
      });
      const third = await app.request(lake);
      expect(((await third.json()) as WarningsResponse).warnings).toEqual([]);
    }
    expect(calls).toHaveLength(2);
    expect(initial).toMatchObject({ expiresAt });
  });

  it("drops a warning whose entries expire together without refreshing the feed early", async () => {
    const { fetch, calls } = upstream(() => new Response(ESTONIA_FEED));
    const { now, advance } = clock(new Date("2026-12-16T05:59:00Z"));
    const app = createApp({ config, fetch, now });
    const path = warningsPath({ country: "EE", lat: "58.9978", lon: "22.7492" });

    const first = await app.request(path);
    expect(await first.json()).toEqual({
      source: "meteoalarm-ee",
      fetchedAt: "2026-12-16T05:59:00.000Z",
      warnings: [expect.objectContaining({ area: "Hiiu county", ends: "2026-12-16T06:00:00.000Z" })],
    });

    advance(120_000);
    const second = await app.request(path);
    expect(((await second.json()) as WarningsResponse).warnings).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("gives a San Marino place the Italian service's Emilia-Romagna warnings", async () => {
    const body = readFileSync(new URL("atom-italy.xml", meteoalarmDir), "utf8");
    const recordedAt = new Date(
      (JSON.parse(readFileSync(new URL("atom-italy.meta.json", meteoalarmDir), "utf8")) as { recordedAt: string }).recordedAt,
    );
    const { fetch, calls } = upstream(() => new Response(body));
    const app = createApp({ config, fetch, now: () => recordedAt, readBoundaryFile: readMeteoalarmSample });

    const response = await app.request(warningsPath({ country: "SM", lat: "43.9356", lon: "12.4473" }));

    expect(await response.json()).toEqual({
      source: "meteoalarm-sm",
      fetchedAt: recordedAt.toISOString(),
      warnings: [
        expect.objectContaining({ event: "Yellow Rain Warning", level: "yellow", area: "Emilia e Romagna" }),
        expect.objectContaining({ event: "Yellow Fog Warning", level: "yellow", area: "Emilia e Romagna" }),
      ],
    });
    expect(calls).toEqual(["https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-italy"]);
  });

  it("returns Keskkonnaagentuur's county warnings for an Estonian place without a description, with one feed fetch for every Estonian place", async () => {
    const { fetch, calls } = upstream(() => new Response(ESTONIA_FEED, { status: 200 }));
    const { now, advance } = clock(ESTONIA_RECORDED_AT);
    const app = createApp({ config, fetch, now });

    const elva = (await (await app.request(warningsPath({ ...ELVA, lang: "fi" }))).json()) as WarningsResponse;
    advance(WARNINGS_MAX_AGE - 1);
    const tallinn = (await (await app.request(warningsPath(TALLINN))).json()) as WarningsResponse;

    expect(elva).toEqual({
      source: "meteoalarm-ee",
      fetchedAt: ESTONIA_RECORDED_AT.toISOString(),
      warnings: [
        {
          id: "2.49.0.0.233.0.20261216082936.10097",
          event: "Glazed ice Level 1",
          level: "yellow",
          onset: "2026-12-16T08:00:00.000Z",
          ends: "2026-12-16T20:00:00.000Z",
          issued: "2026-12-16T08:29:36.000Z",
          area: "Tartu county",
          web: "https://meteoalarm.org?polygon=2ca67339-3445-4bb2-8838-9138815e0bd2,0,1,1",
        },
        {
          id: "2.49.0.0.233.0.20261216101028.10148",
          event: "Fog Level 1",
          level: "yellow",
          onset: "2026-12-16T17:00:00.000Z",
          ends: "2026-12-17T08:00:00.000Z",
          issued: "2026-12-16T10:10:28.000Z",
          area: "Tartu county",
          web: "https://meteoalarm.org?polygon=c9511e55-6b67-45ac-8220-4797a135ae23,0,0,1",
        },
      ],
    } satisfies WarningsResponse);
    expect(tallinn.warnings.map((w) => [w.event, w.area])).toEqual([["Fog Level 1", "Harju county"]]);
    expect(calls).toEqual(["https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-estonia"]);
  });
});

describe("GET /api/warnings: Met Éireann", () => {
  const CORK = { country: "IE", lat: "51.8985", lon: "-8.4756" };
  const DUBLIN = { country: "IE", lat: "53.3498", lon: "-6.2603" };

  it("returns Met Éireann's English county warnings for an Irish place in any UI language, with one feed fetch for every Irish place", async () => {
    const { fetch, calls } = upstream(() => new Response(CORK_KERRY_FEED, { status: 200 }));
    const { now, advance } = clock(CORK_KERRY_AT);
    const app = createApp({ config, fetch, now, readBoundaryFile: readCountySample });

    const cork = (await (await app.request(warningsPath({ ...CORK, lang: "fi" }))).json()) as WarningsResponse;
    advance(WARNINGS_MAX_AGE - 1);
    const dublin = (await (await app.request(warningsPath({ ...DUBLIN, lang: "nb" }))).json()) as WarningsResponse;

    expect(cork).toEqual({
      source: "metie",
      fetchedAt: CORK_KERRY_AT.toISOString(),
      warnings: [
        {
          id: "2.49.0.1.372.0.251206054959.N_Norm000_Weather",
          event: "Rain warning for Cork, Kerry",
          level: "yellow",
          onset: "2025-12-06T05:49:49.000Z",
          ends: "2025-12-06T09:00:00.000Z",
          issued: "2025-12-06T05:49:59.000Z",
          area: "Cork, Kerry",
          description:
            "Rainfall accumulations from heavy showers or longer spells of rain Possible impacts: Localised flooding Poor visibility Difficult travelling conditions",
          web: "https://www.met.ie/warnings",
        },
      ],
    } satisfies WarningsResponse);
    expect(dublin.warnings).toEqual([]);
    expect(calls).toEqual(["https://www.met.ie/Open_Data/json/warning_IRELAND.json"]);
  });
});

describe("GET /api/warnings: cache", () => {
  it("fetches the FMI feed once for different Finnish places within WARNINGS_MAX_AGE", async () => {
    const { fetch, calls } = upstream();
    const { now, advance } = clock();
    const app = createApp({ config, fetch, now });
    const first = (await (await app.request(warningsPath(YLIVIESKA))).json()) as WarningsResponse;
    advance(WARNINGS_MAX_AGE - 1);
    const second = (await (await app.request(warningsPath(PORI))).json()) as WarningsResponse;
    expect(calls).toHaveLength(1);
    expect(first.warnings).toHaveLength(1);
    expect(second).toEqual({ source: "fmi", fetchedAt: RECORDED_AT.toISOString(), warnings: [] });
  });

  it("fetches the FMI feed again once WARNINGS_MAX_AGE has passed since it was fetched", async () => {
    const { fetch, calls } = upstream();
    const { now, advance } = clock();
    const app = createApp({ config, fetch, now });
    await app.request(warningsPath(YLIVIESKA));
    advance(WARNINGS_MAX_AGE);
    const res = await app.request(warningsPath(YLIVIESKA));
    expect(calls).toHaveLength(2);
    expect(((await res.json()) as { fetchedAt: string }).fetchedAt).toBe(
      new Date(RECORDED_AT.getTime() + WARNINGS_MAX_AGE).toISOString(),
    );
  });

  it("answers 502 instead of serving expired warnings when FMI fails", async () => {
    let up = true;
    const { fetch } = upstream(() => (up ? new Response(FEED, { status: 200 }) : new Response("", { status: 503 })));
    const { now, advance } = clock();
    const app = createApp({ config, fetch, now });
    expect((await app.request(warningsPath(YLIVIESKA))).status).toBe(200);
    up = false;
    advance(WARNINGS_MAX_AGE);
    const res = await app.request(warningsPath(YLIVIESKA));
    expect(res.status).toBe(502);
  });

  it("bypasses a fresh cached feed when the warnings cache version changes", async () => {
    const bodies = ["[]", SMHI_FEED];
    const { fetch } = upstream(() => new Response(bodies.shift()));
    const { now } = clock();
    const cache = createMemoryCache(now);
    const eventsWithVersion = async (warningsCacheVersion: number) => {
      const app = createApp({ config, fetch, cache, now, warningsCacheVersion });
      const res = await app.request(warningsPath({ country: "SE", lat: "59.8586", lon: "17.6389" }));
      return ((await res.json()) as WarningsResponse).warnings.map((w) => w.event);
    };
    expect(await eventsWithVersion(1)).toEqual([]);
    expect(await eventsWithVersion(2)).toEqual(["Snow"]);
  });
});

describe("GET /api/warnings: errors", () => {
  it.each([
    ["can't be reached", () => Promise.reject(new TypeError("fetch failed"))],
    ["sends something unparseable", () => new Response("<html>Maintenance</html>", { status: 200 })],
  ])("answers 502 with the source when FMI %s", async (_case, respond) => {
    const res = await getWarnings(YLIVIESKA, upstream(respond).fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "FMI isn't responding", source: "fmi" } satisfies ErrorBody);
  });
});
