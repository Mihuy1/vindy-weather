import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FetchContext } from "../types.ts";
import { warningInLanguage, warningsAt } from "../warnings.ts";
import { fmiWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/fmi-warnings/", import.meta.url);
const FEED = readFileSync(new URL("feed.xml", dir), "utf8");
const META = JSON.parse(readFileSync(new URL("feed.json", dir), "utf8")) as { recordedAt: string };
const RECORDED_AT = new Date(META.recordedAt);

const TRAFFIC_ID = "urn:oid:2.49.0.1.246.0.0.2026.28490849.47319883865070637693896504865793868268";
const BOTHNIA_ID = "urn:oid:2.49.0.1.246.0.0.2026.28490849.39002143955244212835170908282270599401";

function context(respond: () => Response | Promise<Response>) {
  const calls: { url: string; headers: Headers }[] = [];
  const ctx: FetchContext = {
    fetch: async (input, init) => {
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      return respond();
    },
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => RECORDED_AT,
  };
  return { ctx, calls };
}

function feed(body = FEED) {
  return context(() => new Response(body, { status: 200, headers: { "Content-Type": "text/xml" } }));
}

function editedTraffic(edit: (alert: string) => string): string {
  const start = FEED.lastIndexOf("<alert", FEED.indexOf(`<identifier>${TRAFFIC_ID}</identifier>`));
  const end = FEED.indexOf("</alert>", start);
  return FEED.slice(0, start) + edit(FEED.slice(start, end)) + FEED.slice(end);
}

function englishInfo(alert: string, edit: (info: string) => string): string {
  const start = alert.lastIndexOf("<info>", alert.indexOf("<language>en-GB</language>"));
  const end = alert.indexOf("</info>", start);
  return alert.slice(0, start) + edit(alert.slice(start, end)) + alert.slice(end);
}

describe("FMI warnings feed", () => {

  it("returns one warning per area of each alert, in English, with the event verbatim", async () => {
    const { warnings } = await fmiWarnings.fetchWarnings(feed().ctx);
    expect(warnings).toHaveLength(29);
    expect(new Set(warnings.map((w) => w.event))).toEqual(new Set(["Traffic weather warning"]));
    const kalajoki = warnings.find((w) => w.area === "Kalajoki");
    expect(warningInLanguage(kalajoki!, "en")).toEqual({
      id: TRAFFIC_ID,
      replaces: [
        "urn:oid:2.49.0.1.246.0.0.2026.28481191.47319883865070637693896504865793868268",
        "urn:oid:2.49.0.1.246.0.0.2026.28470541.47319883865070637693896504865793868268",
      ],
      event: "Traffic weather warning",
      level: "yellow",
      onset: "2026-11-28T09:00:00.000Z",
      ends: "2026-11-28T22:00:00.000Z",
      issued: "2026-11-26T18:07:29.000Z",
      area: "Kalajoki",
      description:
        "Traffic weather warning: From Saturday noon to the night between Saturday and Sunday, probability for bad road conditions is 20% because of freezing drizzle and rising temperature.",
      web: "https://en.ilmatieteenlaitos.fi/warnings",
      polygons: [{ outer: expect.any(Array) }],
    });
  });

  it("gives Finnish text and area names for fi, Swedish for sv, and English for nb and en", async () => {
    const { warnings } = await fmiWarnings.fetchWarnings(feed().ctx);
    const kaskinen = { lat: 62.3844, lon: 21.2231 };

    const [fi] = warningsAt(warnings, kaskinen, RECORDED_AT, "fi");
    expect(fi).toMatchObject({
      event: "Liikennesää",
      area: "Pohjanmaa",
      description:
        "Liikennesää: Huonon ajokelin todennäköisyys on 20\u00a0% lauantaipäivästä lauantain ja sunnuntain väliseen yöhön jäätävän tihkusateen ja sään lauhtumisen vuoksi.",
      web: "https://www.ilmatieteenlaitos.fi/varoitukset",
    });

    const [sv] = warningsAt(warnings, kaskinen, RECORDED_AT, "sv");
    expect(sv).toMatchObject({
      event: "Trafikvädret",
      area: "Österbotten",
      description:
        "Trafikvädret: Från och med lördag fram till natten mellan lördag och söndag är sannolikheten 20\u00a0% för dåligt väglag p.g.a. Underkylt duggregn och stigande temperatur.",
      web: "https://sv.ilmatieteenlaitos.fi/varningar",
    });

    const [en] = warningsAt(warnings, kaskinen, RECORDED_AT, "en");
    const [nb] = warningsAt(warnings, kaskinen, RECORDED_AT, "nb");
    expect(en).toMatchObject({
      event: "Traffic weather warning",
      area: "Ostrobothnia",
      web: "https://en.ilmatieteenlaitos.fi/warnings",
    });
    expect(nb).toEqual(en);
  });

  it("leaves out sea-area alerts, and keeps a land alert's warnings", async () => {
    const { warnings } = await fmiWarnings.fetchWarnings(feed().ctx);
    expect(warnings.some((w) => w.event === "Wind warning for sea areas")).toBe(false);
    const asSea = editedTraffic((alert) => alert.replaceAll("<value>trafficWeather</value>", "<value>seaWind</value>"));
    expect((await fmiWarnings.fetchWarnings(feed(asSea).ctx)).warnings).toEqual([]);
  });

  it.each(["orange", "red"] as const)("takes the %s warning level from the alert's colour", async (colour) => {
    const body = editedTraffic((alert) =>
      alert.replaceAll("<value>yellow</value>", `<value>${colour}</value>`),
    );
    const { warnings } = await fmiWarnings.fetchWarnings(feed(body).ctx);
    expect(warnings.find((w) => w.area === "Kalajoki")!.level).toBe(colour);
  });

  it("keeps the instruction when the alert has one, with XML entities decoded", async () => {
    const body = editedTraffic((alert) =>
      englishInfo(alert, (info) =>
        info.replace("<web>", "<instruction>Drive slowly &amp; keep your distance.</instruction>\n          <web>"),
      ),
    );
    const { warnings } = await fmiWarnings.fetchWarnings(feed(body).ctx);
    expect(warnings.find((w) => w.area === "Kalajoki")!.instruction).toBe("Drive slowly & keep your distance.");
    expect((await fmiWarnings.fetchWarnings(feed().ctx)).warnings[0]).not.toHaveProperty("instruction");
  });

  it("drops a cancelled alert and the alert it cancels", async () => {
    const cancelTraffic = FEED.replace(
      new RegExp(`(<identifier>${BOTHNIA_ID}</identifier>[\\s\\S]*?)<msgType>Update</msgType>[\\s\\S]*?<references>[^<]*</references>`),
      `$1<msgType>Cancel</msgType><references>urn:oid:2.49.0.0.246.0,${TRAFFIC_ID},2026-11-26T20:07:29+02:00</references>`,
    );
    expect((await fmiWarnings.fetchWarnings(feed(cancelTraffic).ctx)).warnings).toEqual([]);

    const cancelled = editedTraffic((alert) => alert.replace("<msgType>Update</msgType>", "<msgType>Cancel</msgType>"));
    expect((await fmiWarnings.fetchWarnings(feed(cancelled).ctx)).warnings).toEqual([]);
  });

  it("returns no warnings for a feed with no entries", async () => {
    const empty = FEED.slice(0, FEED.indexOf("<entry>")) + "</feed>\n";
    const { warnings } = await fmiWarnings.fetchWarnings(feed(empty).ctx);
    expect(warnings).toEqual([]);
  });

  it("matches both FMI areas at an exact shared edge or vertex without snapping", async () => {
    const west = "62.0,24.0 62.0,25.0 63.0,25.0 63.0,24.0 62.0,24.0";
    const east = "62.0,25.0 63.0,25.0 63.0,26.0 62.0,26.0 62.0,25.0";
    const body = editedTraffic((alert) => {
      const westArea = `<area><areaDesc>West</areaDesc><polygon>${west}</polygon></area>`;
      const eastArea = `<area><areaDesc>East</areaDesc><polygon>${east}</polygon></area>`;
      const withAreas = (block: string, first: string, second: string) =>
        block.replace(/<area>[\s\S]*<\/area>/, `${first}${second}`);
      const secondAlert = alert
        .replace(`<identifier>${TRAFFIC_ID}</identifier>`, "<identifier>urn:oid:test.east</identifier>")
        .replaceAll("<value>yellow</value>", "<value>orange</value>")
        .replaceAll("Traffic weather warning", "Wind warning")
        .replaceAll("Liikennesää", "Tuulivaroitus");
      const firstAlert = englishInfo(alert, (info) => withAreas(info, westArea, ""));
      const eastAlert = englishInfo(secondAlert, (info) => withAreas(info, eastArea, ""));
      return `${firstAlert}</alert><alert>${eastAlert}`;
    });

    const { warnings } = await fmiWarnings.fetchWarnings(feed(body).ctx);
    const eventsAt = (lat: number, lon: number, lang: "en" | "fi" = "en") =>
      warningsAt(warnings, { lat, lon }, RECORDED_AT, lang).map((w) => [w.event, w.level]);

    expect(eventsAt(62.5, 25.0)).toEqual([
      ["Wind warning", "orange"],
      ["Traffic weather warning", "yellow"],
    ]);
    expect(eventsAt(62.0, 25.0)).toEqual([
      ["Wind warning", "orange"],
      ["Traffic weather warning", "yellow"],
    ]);
    expect(eventsAt(62.5, 25.0, "fi")).toEqual([
      ["Tuulivaroitus", "orange"],
      ["Liikennesää", "yellow"],
    ]);
    expect(eventsAt(62.5, 24.999999)).toEqual([["Traffic weather warning", "yellow"]]);
    expect(eventsAt(62.5, 25.000001)).toEqual([["Wind warning", "orange"]]);
  });
});

describe("FMI warnings feed: failures", () => {
  it.each([
    ["an HTML error page", "<html><body>Bad gateway</body></html>"],
    ["an unknown colour", editedTraffic((alert) => alert.replaceAll("<value>yellow</value>", "<value>purple</value>"))],
    ["a garbled time", editedTraffic((alert) => alert.replaceAll("2026-11-28T11:00:00+02:00", "Saturday"))],
  ])("throws SourceUnavailableError for %s", async (_case, body) => {
    await expect(fmiWarnings.fetchWarnings(feed(body).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "fmi",
    });
  });

});
