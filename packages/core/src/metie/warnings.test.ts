import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { FetchContext } from "../types.ts";
import { WARNINGS_MAX_AGE } from "../warnings.ts";
import { metieWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/metie-warnings/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, dir), "utf8");

const EMPTY = fixture("empty.json");
const DONEGAL = fixture("donegal.json");
const CORK_KERRY = fixture("cork-kerry.json");
const NATIONWIDE = fixture("nationwide.json");
const BLIGHT = fixture("blight.json");
const ADVISORY = fixture("advisory.json");

const DONEGAL_AT = new Date("2025-01-24T16:05:54Z");
const CORK_KERRY_AT = new Date("2025-12-06T05:55:11Z");
const NATIONWIDE_AT = new Date("2020-06-10T19:00:00Z");

type Json = Record<string, unknown>;

function feed(body: string, now: Date) {
  const calls: { url: string; headers: Headers }[] = [];
  const ctx: FetchContext = {
    fetch: async (input, init) => {
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
    },
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => now,
  };
  return { ctx, calls };
}

function edited(body: string, edit: (warnings: Json[]) => void): string {
  const warnings = JSON.parse(body) as Json[];
  edit(warnings);
  return JSON.stringify(warnings);
}

async function parsed(body: string, now: Date) {
  return (await metieWarnings.fetchWarnings(feed(body, now).ctx)).warnings;
}

describe("Met Éireann warnings", () => {
  it("asks for Met Éireann's national land-warnings feed with the operator's User-Agent, and expires WARNINGS_MAX_AGE after fetching", async () => {
    const { ctx, calls } = feed(EMPTY, DONEGAL_AT);
    const result = await metieWarnings.fetchWarnings(ctx);
    expect(calls.map((call) => call.url)).toEqual(["https://www.met.ie/Open_Data/json/warning_IRELAND.json"]);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
    expect(result).toEqual({
      source: "metie",
      warnings: [],
      fetchedAt: DONEGAL_AT.toISOString(),
      expiresAt: new Date(DONEGAL_AT.getTime() + WARNINGS_MAX_AGE).toISOString(),
    });
  });

  it("returns one warning per Met Éireann warning, with Met Éireann's headline, times, county and description", async () => {
    const warnings = await parsed(DONEGAL, DONEGAL_AT);
    expect(warnings).toEqual([
      {
        id: "2.49.0.1.372.0.250124141847.N_Norm000_Weather",
        event: "Wind warning for Donegal",
        level: "yellow",
        onset: "2025-01-24T16:00:00.000Z",
        ends: "2025-01-24T23:00:00.000Z",
        issued: "2025-01-24T14:18:47.000Z",
        area: "Donegal",
        description:
          "Storm Éowyn: Strong to near gale force westerly winds with further damaging gusts. Impacts: • Hazardous travelling conditions • Damage to already weakened structures • Fallen trees",
        web: "https://www.met.ie/warnings",
        regionCodes: ["EI06"],
      },
      expect.objectContaining({ event: "Snow-Ice warning for Donegal", area: "Donegal", level: "yellow" }),
    ]);
  });

  it("names every county of a multi-county warning in Met Éireann's order", async () => {
    const [warning] = await parsed(CORK_KERRY, CORK_KERRY_AT);
    expect(warning).toMatchObject({ event: "Rain warning for Cork, Kerry", area: "Cork, Kerry", level: "yellow" });
    expect(warning!.regionCodes).toEqual(["EI04", "EI11"]);
  });

  it("names the listed counties when one of the 26 is missing", async () => {
    const body = edited(NATIONWIDE, ([warning]) => {
      warning!.regions = (warning!.regions as string[]).filter((code) => code !== "EI07");
    });
    const [warning] = await parsed(body, NATIONWIDE_AT);
    expect(warning!.area.split(", ")).toHaveLength(25);
    expect(warning!.area).not.toContain("Dublin");
    expect(warning!.regionCodes).not.toContain("EI07");
  });

  it.each([
    ["Orange", "orange"],
    ["red", "red"],
  ])("takes the warning level from level %j", async (value, level) => {
    const body = edited(CORK_KERRY, ([warning]) => {
      warning!.level = value;
    });
    expect((await parsed(body, CORK_KERRY_AT)).map((w) => w.level)).toEqual([level]);
  });

  it("leaves out advisories and potato blight notices, which are not weather warnings", async () => {
    expect(await parsed(ADVISORY, new Date("2024-11-17T17:20:32Z"))).toEqual([]);
    expect(await parsed(BLIGHT, new Date("2021-09-27T04:07:03Z"))).toEqual([]);
    const blightWarning = edited(CORK_KERRY, ([warning]) => {
      warning!.capId = "2.49.0.1.372.0.240502224446.N_Norm000_Blight";
      warning!.headline = "Blight Advisory";
    });
    expect(await parsed(blightWarning, CORK_KERRY_AT)).toEqual([]);
  });

  it("ignores sea-area codes and leaves out a warning that has only sea areas", async () => {
    const withSea = edited(CORK_KERRY, ([warning]) => {
      warning!.regions = ["EI815", "EI04", "EI816", "EI11"];
    });
    expect((await parsed(withSea, CORK_KERRY_AT)).map((w) => w.area)).toEqual(["Cork, Kerry"]);
    const seaOnly = edited(CORK_KERRY, ([warning]) => {
      warning!.regions = ["EI815", "EI816"];
    });
    expect(await parsed(seaOnly, CORK_KERRY_AT)).toEqual([]);
  });

  it("turns HTML in the description into plain text with paragraph breaks and bullets, keeping every word", async () => {
    const body = edited(CORK_KERRY, ([warning]) => {
      warning!.description =
        "<p>Rainfall accumulations from heavy showers or longer spells of rain.</p><p>Possible impacts:</p><ul><li>Localised flooding</li><li>Poor visibility &amp; spray</li><li>Difficult travelling conditions</li></ul><p>Valid 6&nbsp;am&ndash;9 am<br/>Updated &#8220;hourly&#8221; (visibility < 200 m and gusts > 90 km/h)</p>";
    });
    const [warning] = await parsed(body, CORK_KERRY_AT);
    expect(warning!.description).toBe(
      [
        "Rainfall accumulations from heavy showers or longer spells of rain.",
        "",
        "Possible impacts:",
        "",
        "• Localised flooding",
        "• Poor visibility & spray",
        "• Difficult travelling conditions",
        "",
        "Valid 6 am–9 am",
        "Updated “hourly” (visibility < 200 m and gusts > 90 km/h)",
      ].join("\n"),
    );
  });

  it("throws SourceUnavailableError on an HTTP error, a garbled response, an unknown level or an unknown county code", async () => {
    const failed: FetchContext = {
      ...feed(EMPTY, CORK_KERRY_AT).ctx,
      fetch: async () => new Response("Bad gateway", { status: 502 }),
    };
    const unknownLevel = edited(CORK_KERRY, ([warning]) => {
      warning!.level = "Purple";
    });
    const unknownCounty = edited(CORK_KERRY, ([warning]) => {
      warning!.regions = ["EI05"];
    });
    for (const ctx of [
      failed,
      feed("<html>Maintenance</html>", CORK_KERRY_AT).ctx,
      feed("{}", CORK_KERRY_AT).ctx,
      feed(unknownLevel, CORK_KERRY_AT).ctx,
      feed(unknownCounty, CORK_KERRY_AT).ctx,
    ]) {
      await expect(metieWarnings.fetchWarnings(ctx)).rejects.toMatchObject({
        name: "SourceUnavailableError",
        source: "metie",
      });
    }
  });
});
