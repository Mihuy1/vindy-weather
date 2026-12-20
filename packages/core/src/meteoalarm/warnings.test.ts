import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function entriesEdited(xml: string, edit: (entry: string) => string): string {
  return xml.replace(/<entry>[\s\S]*?<\/entry>/g, edit);
}

function entriesReordered(xml: string, order: (entries: string[]) => string[]): string {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g)!;
  const start = xml.indexOf(entries[0]!);
  const end = xml.lastIndexOf(entries.at(-1)!) + entries.at(-1)!.length;
  return xml.slice(0, start) + order(entries).join("\n") + xml.slice(end);
}

async function warningsFor(body: string, coordinates: Coordinates, now = RECORDED_AT) {
  const { warnings } = await estonia.fetchWarnings(feed(body, now).ctx);
  return warningsAt(warnings, coordinates, now).map((w) => [w.event, w.level, w.area]);
}

describe("MeteoAlarm warnings for Estonia", () => {
  it("returns one warning per county from the Atom feed, without a description, and leaves out sea, lake and port areas", async () => {
    const { warnings } = await estonia.fetchWarnings(feed().ctx);

    expect(new Set(warnings.map((w) => w.area))).toEqual(
      new Set([
        "Harju county",
        "Ida-Viru county",
        "Järva county",
        "Jõgeva county",
        "Lääne county",
        "Lääne-Viru county",
        "Põlva county",
        "Pärnu county",
        "Rapla county",
        "Tartu county",
        "Valga county",
        "Viljandi county",
        "Võru county",
      ]),
    );
    expect(warnings.filter((w) => w.area === "Harju county").map((w) => w.event)).toEqual(["Fog Level 1"]);
    const early = await estonia.fetchWarnings(feed(FEED, new Date("2026-12-16T05:00:00Z")).ctx);
    expect(early.warnings.find((w) => w.id === HIIU_ICE && w.area === "Hiiu county")).toEqual({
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
});

describe("MeteoAlarm warnings for Israel", () => {
  it('keeps land warnings, drops "Sea - …" areas and drops entries that have already ended', async () => {
    const { warnings } = await israel.fetchWarnings(feed(ISRAEL_FEED, ISRAEL_RECORDED_AT).ctx);

    expect(warnings.some((w) => w.area.startsWith("Sea - "))).toBe(false);
    expect(warnings.filter((w) => w.area === "Gush Dan").map((w) => w.event)).toEqual(["RAIN-FLOOD"]);
    const morning = new Date("2026-12-16T10:00:00Z");
    const earlier = await israel.fetchWarnings(feed(ISRAEL_FEED, morning).ctx);
    expect(warningsAt(earlier.warnings, TEL_AVIV, morning).map((w) => [w.event, w.level, w.area])).toEqual([
      ["RAIN-FLOOD", "yellow", "Gush Dan"],
      ["THUNDERSTORM", "yellow", "Gush Dan"],
    ]);
    expect(warningsAt(warnings, TEL_AVIV, ISRAEL_RECORDED_AT).map((w) => [w.event, w.level, w.area])).toEqual([
      ["RAIN-FLOOD", "yellow", "Gush Dan"],
    ]);
    expect(warningsAt(warnings, TEL_AVIV, new Date("2026-12-16T15:00:00Z"))).toEqual([]);
  });

  it("drops a code-only sea area named by the Israeli land rule", async () => {
    const body = entriesEdited(ISRAEL_FEED, (entry) =>
      entry.includes("<cap:areaDesc>Sea - Center<")
        ? entry.replace(/<cap:polygon>[^<]+<\/cap:polygon>/g, "<cap:geocode><valueName>EMMA_ID</valueName><value>IL999</value></cap:geocode>")
        : entry,
    );
    const morning = new Date("2026-12-16T10:00:00Z");
    const { warnings } = await israel.fetchWarnings(feed(body, morning).ctx);
    expect(warnings.some((w) => w.area.startsWith("Sea - "))).toBe(false);
    expect(warningsAt(warnings, TEL_AVIV, morning).map((w) => w.event)).toContain("RAIN-FLOOD");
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

  const lunel: Coordinates = { lat: 43.677, lon: 4.135 };
  const thunderstorms = (warnings: Awaited<ReturnType<typeof france.fetchWarnings>>["warnings"]) =>
    warningsAt(warnings, lunel, RECORDED_AT).filter((w) => w.event === "Moderate thunderstorm warning").map((w) => w.area);

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fails the whole feed and logs the code when a current land area has no known region, rather than skipping it", async () => {
    const body = frenchFeed.replaceAll("FR813", "FR999");

    await expect(france.fetchWarnings(feed(body).ctx)).rejects.toThrow(SourceUnavailableError);
    expect(console.warn).toHaveBeenCalledWith(expect.any(String), [
      expect.objectContaining({ area: "Hérault", geocodes: [{ name: "NUTS3", value: "FR999" }] }),
    ]);
  });

  it.each([
    ["has ended", "2026-12-15T23:00:00", (entry: string) => entry],
    [
      "is cancelled",
      "2026-12-17T23:00:00",
      (entry: string) => entry.replace("<cap:message_type>Alert</cap:message_type>", "<cap:message_type>Cancel</cap:message_type>"),
    ],
  ])("doesn't fail the feed for an unknown region in an entry that %s, using the clock it is given", async (_case, expires, edit) => {
    const body = entriesEdited(frenchFeed, (entry) => {
      if (!entry.includes(`<cap:expires>${expires}+00:00`) || !entry.includes("<cap:areaDesc>Haute-Savoie<")) return entry;
      return edit(entry.replace("FR718", "FR999"));
    });

    const { warnings } = await france.fetchWarnings(feed(body).ctx);
    expect(warnings.some((w) => w.area === "Haute-Savoie")).toBe(true);
    expect(warnings.some((w) => w.event === "Moderate thunderstorm warning")).toBe(true);
    if (expires === "2026-12-15T23:00:00") {
      await expect(france.fetchWarnings(feed(body, new Date("2026-12-15T12:00:00Z")).ctx)).rejects.toThrow(
        SourceUnavailableError,
      );
    }
  });

  it.each([
    [
      "the entry's alias when its EMMA_ID is unknown",
      (entry: string) =>
        entry.replace("<cap:geocode>", "<cap:geocode><valueName>EMMA_ID</valueName><value>FR999</value></cap:geocode><cap:geocode>"),
    ],
    [
      "another current entry for the same warning and area",
      (entry: string) => entry.replace("FR813", "FR999").replace("EMMA_ID:FR020", "EMMA_ID:FR999") + entry,
    ],
    [
      "another current entry when the unknown code has expired",
      (entry: string) => entry
          .replace("FR813", "FR999")
          .replace("EMMA_ID:FR020", "EMMA_ID:FR999")
          .replace(/<cap:expires>[^<]+/, "<cap:expires>2026-12-16T14:00:00Z") + entry,
    ],
  ])("recovers an area from %s", async (_case, edit) => {
    const body = entriesEdited(frenchFeed, (entry) =>
      entry.includes("<cap:areaDesc>Hérault</cap:areaDesc>") && entry.includes("757023") ? edit(entry) : entry,
    );

    const { warnings } = await france.fetchWarnings(feed(body).ctx);
    expect(thunderstorms(warnings)).toEqual(["Hérault"]);
    expect(warnings.find((w) => w.area === "Hérault" && w.event === "Moderate thunderstorm warning")?.web)
      .toBe("https://meteoalarm.org?geocode=EMMA_ID:FR020");
  });

  it("prefers an explicit known EMMA_ID over an earlier alias for a different area", async () => {
    const body = entriesEdited(frenchFeed, (entry) =>
      entry.includes("<cap:areaDesc>Hérault</cap:areaDesc>") && entry.includes("757023")
        ? entry.replace("FR813", "FR812").replace("</cap:geocode>", "</cap:geocode><cap:geocode><valueName>EMMA_ID</valueName><value>FR020</value></cap:geocode>")
        : entry,
    );

    const { warnings } = await france.fetchWarnings(feed(body).ctx);
    expect(thunderstorms(warnings)).toEqual(["Hérault"]);
  });

  it("reports only the current unknown code when its paired known code has expired", async () => {
    const body = entriesEdited(frenchFeed, (entry) =>
      entry.includes("<cap:areaDesc>Hérault</cap:areaDesc>") && entry.includes("757023")
        ? entry.replace(/<cap:expires>[^<]+/, "<cap:expires>2026-12-16T14:00:00Z") + entry.replace("FR813", "FR999")
        : entry,
    );

    for (const xml of [body, entriesReordered(body, (entries) => entries.reverse())]) {
      await expect(france.fetchWarnings(feed(xml).ctx)).rejects.toThrow(SourceUnavailableError);
      expect(console.warn).toHaveBeenLastCalledWith(expect.any(String), [
        { area: "Hérault", geocodes: [{ name: "NUTS3", value: "FR999" }] },
      ]);
    }
  });

  it("gives a place in Bludenz its warning despite the Austrian district's AT8 code", async () => {
    const austria = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-at")!;
    const body = readFileSync(new URL("atom-austria.xml", dir), "utf8").replace("AT612", "AT801").replaceAll("Liezen", "Bludenz");
    const during = new Date("2026-12-14T12:00:00Z");
    const { warnings } = await austria.fetchWarnings(feed(body, during).ctx);
    expect(warningsAt(warnings, { lat: 47.154, lon: 9.82 }, during)).toMatchObject([
      { event: "Snow-Icewarning", level: "yellow", area: "Bludenz" },
    ]);
  });

  it("gives a Graz-Umgebung warning to Seiersberg but not to central Graz, which the district surrounds", async () => {
    const austria = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-at")!;
    const body = readFileSync(new URL("atom-austria.xml", dir), "utf8").replace("AT612", "AT606").replaceAll("Liezen", "Graz-Umgebung");
    const during = new Date("2026-12-14T12:00:00Z");
    const { warnings } = await austria.fetchWarnings(feed(body, during).ctx);
    expect(warningsAt(warnings, { lat: 47.0, lon: 15.41 }, during)).toMatchObject([{ area: "Graz-Umgebung" }]);
    expect(warningsAt(warnings, { lat: 47.07, lon: 15.44 }, during)).toEqual([]);
  });

  describe("when an area comes both as a code and as a polygon", () => {
    const netherlands = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-nl")!;
    const saved = readFileSync(new URL("atom-netherlands.xml", dir), "utf8");
    const polygonsFirst = (xml: string) =>
      entriesReordered(xml, (entries) => [...entries.filter((e) => e.includes("<cap:polygon")), ...entries.filter((e) => !e.includes("<cap:polygon"))]);
    const IJSSELMEER: Coordinates = { lat: 52.75, lon: 5.4 };
    const GRONINGEN: Coordinates = { lat: 53.22, lon: 6.57 };
    const areasAt = async (body: string, place: Coordinates) =>
      warningsAt((await netherlands.fetchWarnings(feed(body).ctx)).warnings, place, RECORDED_AT).map((w) => w.area);

    it("uses the supplied polygon, whatever the order of the entries and even when the code is unknown or names another region", async () => {
      const land = saved.replaceAll("NL810", "NL007");
      for (const body of [land, polygonsFirst(land), land.replaceAll("NL007", "NL999"), polygonsFirst(land.replaceAll("NL007", "NL999"))]) {
        expect(await areasAt(body, IJSSELMEER)).toEqual(["IJsselmeer"]);
        expect(await areasAt(body, GRONINGEN)).toEqual([]);
      }
      const { warnings } = await netherlands.fetchWarnings(feed(land).ctx);
      expect(warnings).toMatchObject([{ area: "IJsselmeer", web: expect.stringContaining("?polygon=") }]);
      expect(warnings[0]!.polygons).toHaveLength(1);
    });

    it("excludes marine pairs in either order and ignores Test and Cancel codes", async () => {
      for (const body of [saved, polygonsFirst(saved), entriesEdited(saved, (e) => (e.includes("<cap:polygon") ? "" : e))]) {
        const { warnings } = await netherlands.fetchWarnings(feed(body).ctx);
        expect(warnings).toEqual([]);
      }

      const ignorePairedCode = (entry: string) => entry.includes("<value>NL810</value>");
      const test = entriesEdited(saved, (entry) =>
        ignorePairedCode(entry) ? entry.replace("<cap:status>Actual", "<cap:status>Test") : entry,
      );
      const cancel = entriesEdited(saved, (entry) =>
        ignorePairedCode(entry) ? entry.replace("<cap:message_type>Update", "<cap:message_type>Cancel") : entry,
      );
      for (const body of [test, cancel]) {
        expect(await areasAt(body, IJSSELMEER)).toEqual(["IJsselmeer"]);
      }
    });

    it.each(["expired paired entry", "same entry"])("drops a live polygon with a sea code in the %s", async (location) => {
      const body = entriesEdited(saved, (entry) => {
        if (!entry.includes("<cap:areaDesc>IJsselmeer<")) return entry;
        if (entry.includes("<cap:polygon>")) {
          return location === "same entry"
            ? entry.replace("<cap:polygon>", [
                "<cap:geocode><valueName>EMMA_ID</valueName><value>NL007</value></cap:geocode>",
                "<cap:geocode><valueName>EMMA_ID</valueName><value>NL810</value></cap:geocode>",
                "<cap:polygon>",
              ].join(""))
            : entry;
        }
        return location === "same entry"
          ? ""
          : entry.replace(/<cap:expires>[^<]+/, "<cap:expires>2026-12-16T14:00:00Z");
      });

      expect(await areasAt(body, IJSSELMEER)).toEqual([]);
    });

    it("gives each area of one feed the format it supplies", async () => {
      const mixed = entriesEdited(saved.replaceAll("NL810", "NL999").replaceAll("NL811", "NL008"), (entry) =>
        entry.includes("<cap:polygon") && entry.includes("<cap:areaDesc>Marken<") ? "" : entry,
      );
      const FLEVOLAND: Coordinates = { lat: 52.55, lon: 5.6 };
      expect(await areasAt(mixed, IJSSELMEER)).toEqual(["IJsselmeer"]);
      expect(await areasAt(mixed, FLEVOLAND)).toEqual(["Marken"]);
    });
  });
});
