import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import type { Coordinates, FetchContext } from "../types.ts";
import { warningsAt } from "../warnings.ts";
import { METEOALARM_WARNINGS } from "./warnings.ts";

const dir = new URL("../../fixtures/meteoalarm/", import.meta.url);
const FEED = readFileSync(new URL("atom-estonia.xml", dir), "utf8");
const META = JSON.parse(readFileSync(new URL("atom-estonia.meta.json", dir), "utf8")) as { recordedAt: string };
const RECORDED_AT = new Date(META.recordedAt);

const ISRAEL_FEED = readFileSync(new URL("atom-israel.xml", dir), "utf8");
const ISRAEL_RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("atom-israel.meta.json", dir), "utf8")) as { recordedAt: string }).recordedAt,
);

const TALLINN: Coordinates = { lat: 59.437, lon: 24.7536 };
const HAAPSALU: Coordinates = { lat: 58.9431, lon: 23.5414 };
const KARDLA: Coordinates = { lat: 58.9978, lon: 22.7492 };
const ELVA: Coordinates = { lat: 58.2225, lon: 26.4211 };
const OTEPAA: Coordinates = { lat: 58.0581, lon: 26.4961 };
const TEL_AVIV: Coordinates = { lat: 32.0853, lon: 34.7818 };

const TARTU_ICE = "2.49.0.0.233.0.20261216082936.10097";
const HIIU_ICE = "2.49.0.0.233.0.20261216013233.10087";

const estonia = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-ee")!;
const israel = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-il")!;

function feed(body = FEED, now = RECORDED_AT) {
  const ctx: FetchContext = {
    fetch: async () => new Response(body, { status: 200, headers: { "Content-Type": "application/atom+xml" } }),
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => now,
  };
  return { ctx };
}

function edited(identifier: string, area: string, edit: (entry: string) => string): string {
  let found = false;
  const body = FEED.replace(/<entry>[\s\S]*?<\/entry>/g, (entry) => {
    if (!entry.includes(`<cap:identifier>${identifier}</cap:identifier>`)) return entry;
    if (!entry.includes(`<cap:areaDesc>${area}</cap:areaDesc>`)) return entry;
    found = true;
    return edit(entry);
  });
  if (!found) throw new Error(`The saved feed has no ${identifier} for ${area}`);
  return body;
}

async function warningsFor(body: string, coordinates: Coordinates, now = RECORDED_AT) {
  const { warnings } = await estonia.fetchWarnings(feed(body).ctx);
  return warningsAt(warnings, coordinates, now).map((w) => [w.event, w.level, w.area]);
}

describe("MeteoAlarm warnings for Estonia", () => {
  it("returns one warning per county from the Atom feed, without a description, and leaves out sea, lake and port areas", async () => {
    const { warnings } = await estonia.fetchWarnings(feed().ctx);

    expect(new Set(warnings.map((w) => w.area))).toEqual(
      new Set([
        "Harju county",
        "Hiiu county",
        "Ida-Viru county",
        "Järva county",
        "Jõgeva county",
        "Lääne county",
        "Lääne-Viru county",
        "Põlva county",
        "Pärnu county",
        "Rapla county",
        "Saare county",
        "Tartu county",
        "Valga county",
        "Viljandi county",
        "Võru county",
      ]),
    );
    expect(warnings.filter((w) => w.area === "Harju county").map((w) => w.event)).toEqual([
      "Fog Level 1",
      "Glazed ice Level 1",
    ]);
    expect(warnings.find((w) => w.id === HIIU_ICE && w.area === "Hiiu county")).toEqual({
      id: HIIU_ICE,
      event: "Glazed ice Level 1",
      level: "yellow",
      onset: "2026-12-16T00:00:00.000Z",
      ends: "2026-12-16T06:00:00.000Z",
      issued: "2026-12-16T01:32:33.000Z",
      area: "Hiiu county",
      web: "https://meteoalarm.org?polygon=9eb98927-167f-47d5-83b5-2b5680adfd6d,0,0,1",
      polygons: [{ outer: expect.any(Array) }, { outer: expect.any(Array) }],
    });
  });

  it("gives a place the warnings of the county it is in, across all of the county's polygons, until they end, and none from a sea area around it", async () => {
    expect(await warningsFor(FEED, TALLINN)).toEqual([["Fog Level 1", "yellow", "Harju county"]]);
    const reworded = FEED.replaceAll("<entry>", '<entry xml:lang="en">').replaceAll(">Harju county<", "><![CDATA[Harju county]]><");
    expect(await warningsFor(reworded, TALLINN)).toEqual([["Fog Level 1", "yellow", "Harju county"]]);
    expect(await warningsFor(FEED, HAAPSALU)).toEqual([["Fog Level 1", "yellow", "Lääne county"]]);
    expect(await warningsFor(FEED, ELVA)).toEqual([
      ["Glazed ice Level 1", "yellow", "Tartu county"],
      ["Fog Level 1", "yellow", "Tartu county"],
    ]);
    expect(await warningsFor(FEED, OTEPAA)).toEqual([["Fog Level 1", "yellow", "Valga county"]]);
    expect(await warningsFor(FEED, KARDLA, new Date("2026-12-16T05:00:00Z"))).toEqual([
      ["Glazed ice Level 1", "yellow", "Hiiu county"],
    ]);
    expect(await warningsFor(FEED, KARDLA)).toEqual([]);
  });

  it.each([
    ["Orange", "orange"],
    ["Red", "red"],
  ])("takes the level from the colour word %j that starts the entry title", async (colour, level) => {
    const body = edited(TARTU_ICE, "Tartu county", (entry) =>
      entry.replace("<title>Yellow Snow-ice Warning", `<title>${colour} Snow-ice Warning`),
    );
    expect(await warningsFor(body, ELVA)).toEqual([
      ["Glazed ice Level 1", level, "Tartu county"],
      ["Fog Level 1", "yellow", "Tartu county"],
    ]);
  });

  it("skips green all-clears, entries that aren't Actual and cancellations", async () => {
    const green = edited(TARTU_ICE, "Tartu county", (entry) => entry.replace("<title>Yellow ", "<title>Green "));
    const test = edited(TARTU_ICE, "Tartu county", (entry) =>
      entry.replace("<cap:status>Actual</cap:status>", "<cap:status>Test</cap:status>"),
    );
    const cancel = edited(TARTU_ICE, "Tartu county", (entry) =>
      entry.replace("<cap:message_type>Update</cap:message_type>", "<cap:message_type>Cancel</cap:message_type>"),
    );
    for (const body of [green, test, cancel]) {
      expect(await warningsFor(body, ELVA)).toEqual([["Fog Level 1", "yellow", "Tartu county"]]);
    }
  });

  it("throws SourceUnavailableError on an HTTP error, a garbled or cut-off response or a title with an unknown colour", async () => {
    const failedCtx: FetchContext = {
      ...feed().ctx,
      fetch: async () => new Response("Not Acceptable", { status: 406 }),
    };
    const purple = edited(TARTU_ICE, "Tartu county", (entry) => entry.replace("<title>Yellow ", "<title>Purple "));
    const cutOff = FEED.slice(0, FEED.indexOf("</entry>") + "</entry>".length);
    for (const ctx of [failedCtx, feed("<html>Maintenance</html>").ctx, feed(cutOff).ctx, feed(purple).ctx]) {
      await expect(estonia.fetchWarnings(ctx)).rejects.toThrow(SourceUnavailableError);
    }
  });

  it("matches both MeteoAlarm supplied polygons at an exact shared edge or vertex without snapping", async () => {
    const west = "57.0,26.0 57.0,26.5 57.5,26.5 57.5,26.0 57.0,26.0";
    const east = "57.0,26.5 57.5,26.5 57.5,27.0 57.0,27.0 57.0,26.5";
    const withWest = edited(TARTU_ICE, "Tartu county", (entry) =>
      entry.replace(/<cap:polygon>[\s\S]*?<\/cap:polygon>/, `<cap:polygon>${west}</cap:polygon>`),
    );
    const body = withWest.replace(/<entry>[\s\S]*?<\/entry>/g, (entry) =>
      entry.includes("<cap:identifier>2.49.0.0.233.0.20261216101028.10148</cap:identifier>") &&
      entry.includes("<cap:areaDesc>Valga county</cap:areaDesc>")
        ? entry.replace(/<cap:polygon>[\s\S]*?<\/cap:polygon>/, `<cap:polygon>${east}</cap:polygon>`)
        : entry,
    );

    expect(await warningsFor(body, { lat: 57.25, lon: 26.5 })).toEqual([
      ["Glazed ice Level 1", "yellow", "Tartu county"],
      ["Fog Level 1", "yellow", "Valga county"],
    ]);
    expect(await warningsFor(body, { lat: 57.0, lon: 26.5 })).toEqual([
      ["Glazed ice Level 1", "yellow", "Tartu county"],
      ["Fog Level 1", "yellow", "Valga county"],
    ]);
    expect(await warningsFor(body, { lat: 57.25, lon: 26.499999 })).toEqual([
      ["Glazed ice Level 1", "yellow", "Tartu county"],
    ]);
    expect(await warningsFor(body, { lat: 57.25, lon: 26.500001 })).toEqual([
      ["Fog Level 1", "yellow", "Valga county"],
    ]);
  });
});

describe("MeteoAlarm warnings for Israel", () => {
  it('keeps land warnings, drops "Sea - …" areas and drops entries that have already ended', async () => {
    const { warnings } = await israel.fetchWarnings(feed(ISRAEL_FEED, ISRAEL_RECORDED_AT).ctx);

    expect(warnings.some((w) => w.area.startsWith("Sea - "))).toBe(false);
    expect(warnings.some((w) => w.area === "Gush Dan")).toBe(true);
    expect(warningsAt(warnings, TEL_AVIV, new Date("2026-12-16T10:00:00Z")).map((w) => [w.event, w.level, w.area])).toEqual([
      ["RAIN-FLOOD", "yellow", "Gush Dan"],
      ["THUNDERSTORM", "yellow", "Gush Dan"],
    ]);
    expect(warningsAt(warnings, TEL_AVIV, ISRAEL_RECORDED_AT).map((w) => [w.event, w.level, w.area])).toEqual([
      ["RAIN-FLOOD", "yellow", "Gush Dan"],
    ]);
    expect(warningsAt(warnings, TEL_AVIV, new Date("2026-12-16T15:00:00Z"))).toEqual([]);
  });
});

describe("MeteoAlarm warning regions", () => {
  const france = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-fr")!;
  const frenchFeed = readFileSync(new URL("atom-france.xml", dir), "utf8");

  it("matches NUTS3 areas on opposite sides of the Vidourle in Lunel and Gallargues-le-Montueux", async () => {
    const { warnings } = await france.fetchWarnings(feed(frenchFeed).ctx);
    const areas = (place: Coordinates) =>
      warningsAt(warnings, place, RECORDED_AT).filter((w) => w.event === "Moderate thunderstorm warning").map((w) => w.area);
    expect(areas({ lat: 43.677, lon: 4.135 })).toEqual(["Hérault"]);
    expect(areas({ lat: 43.72, lon: 4.173 })).toEqual(["Gard"]);
  });

  it("skips an unknown region without losing the other areas", async () => {
    const { warnings } = await france.fetchWarnings(feed(frenchFeed.replaceAll("FR813", "FR999")).ctx);
    expect(warnings.map((w) => w.area)).not.toContain("Hérault");
    expect(warnings.map((w) => w.area)).toContain("Gard");
  });

  it("gives a place in Bludenz its warning despite the Austrian district's AT8 code", async () => {
    const austria = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-at")!;
    const body = readFileSync(new URL("atom-austria.xml", dir), "utf8").replace("AT612", "AT801").replaceAll("Liezen", "Bludenz");
    const { warnings } = await austria.fetchWarnings(feed(body).ctx);
    const during = new Date("2026-12-14T12:00:00Z");
    expect(warningsAt(warnings, { lat: 47.154, lon: 9.82 }, during)).toMatchObject([
      { event: "Snow-Icewarning", level: "yellow", area: "Bludenz" },
    ]);
  });

  it("gives a Graz-Umgebung warning to Seiersberg but not to central Graz, which the district surrounds", async () => {
    const austria = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-at")!;
    const body = readFileSync(new URL("atom-austria.xml", dir), "utf8").replace("AT612", "AT606").replaceAll("Liezen", "Graz-Umgebung");
    const { warnings } = await austria.fetchWarnings(feed(body).ctx);
    const during = new Date("2026-12-14T12:00:00Z");
    expect(warningsAt(warnings, { lat: 47.0, lon: 15.41 }, during)).toMatchObject([{ area: "Graz-Umgebung" }]);
    expect(warningsAt(warnings, { lat: 47.07, lon: 15.44 }, during)).toEqual([]);
  });

  it("keeps the Dutch polygon once for land and drops both entries for sea", async () => {
    const netherlands = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-nl")!;
    const saved = readFileSync(new URL("atom-netherlands.xml", dir), "utf8");
    expect((await netherlands.fetchWarnings(feed(saved).ctx)).warnings.map((w) => w.area)).not.toContain("IJsselmeer");
    const { warnings } = await netherlands.fetchWarnings(feed(saved.replaceAll("NL810", "NL007")).ctx);
    expect(warnings).toMatchObject([{ area: "IJsselmeer", web: expect.stringContaining("?polygon=") }]);
    expect(warnings[0]!.polygons).toHaveLength(1);
  });
});
