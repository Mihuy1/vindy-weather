import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Coordinates, FetchContext } from "../types.ts";
import { warningInLanguage, warningsAt } from "../warnings.ts";
import { smhiWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/smhi-warnings/", import.meta.url);
const FEED = readFileSync(new URL("feed.json", dir), "utf8");
const EDITED = readFileSync(new URL("edited.json", dir), "utf8");
const META = JSON.parse(readFileSync(new URL("feed.meta.json", dir), "utf8")) as { recordedAt: string };
const RECORDED_AT = new Date(META.recordedAt);

const NYKOPING: Coordinates = { lat: 58.753, lon: 17.0079 };
const KATRINEHOLM: Coordinates = { lat: 58.9959, lon: 16.2072 };
const UPPSALA: Coordinates = { lat: 59.8586, lon: 17.6389 };
const BORGHOLM: Coordinates = { lat: 56.879, lon: 16.656 };
const KALMAR: Coordinates = { lat: 56.6634, lon: 16.3566 };
const JONKOPING: Coordinates = { lat: 57.7826, lon: 14.1618 };

const SODERMANLAND_WIND = 3277;
const KALMAR_WATER = 3180;

type Json = Record<string, any>;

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

function feed(body = EDITED) {
  return context(() => new Response(body, { status: 200, headers: { "Content-Type": "application/json" } }));
}

function edited(id: number, edit: (warning: Json, area: Json) => void, body = EDITED): string {
  const warnings = JSON.parse(body) as Json[];
  const warning = warnings.find((w) => w.id === id)!;
  edit(warning, warning.warningAreas[0]);
  return JSON.stringify(warnings);
}

async function warningsFor(body: string, coordinates: Coordinates) {
  const { warnings } = await smhiWarnings.fetchWarnings(feed(body).ctx);
  return warningsAt(warnings, coordinates, RECORDED_AT);
}

describe("SMHI warnings feed", () => {

  it("leaves out MESSAGE notices, which are all the recorded feed holds", async () => {
    expect((await smhiWarnings.fetchWarnings(feed(FEED).ctx)).warnings).toEqual([]);
  });

  it("returns a warning area in English, with the event verbatim and the instruction apart", async () => {
    const { warnings } = await smhiWarnings.fetchWarnings(feed().ctx);
    expect(warnings.map((w) => [w.event, w.level, w.area])).toEqual([
      ["Risk for water shortage", "yellow", "Jönköping County"],
      ["Snow", "orange", "Uppsala County"],
      ["Wind", "yellow", "Södermanland County"],
    ]);
    expect(warningInLanguage(warnings.find((w) => w.event === "Wind")!, "en")).toEqual({
      id: "10331",
      event: "Wind",
      level: "yellow",
      onset: "2026-11-27T06:00:00.000Z",
      ends: "2026-11-27T18:00:00.000Z",
      issued: "2026-11-26T17:45:00.000Z",
      area: "Södermanland County",
      description: "Gusts of 21-25 m/s.\n\nWhat happens?: Trees may fall and cause power outages.",
      instruction: "Secure loose objects outdoors.",
      web: "https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories",
      polygons: [{ outer: expect.any(Array) }],
    });
  });

  it("gives Swedish text and the Swedish warnings page for sv, and English for fi, nb and en", async () => {
    const { warnings } = await smhiWarnings.fetchWarnings(feed().ctx);

    const [windSv] = warningsAt(warnings, NYKOPING, RECORDED_AT, "sv");
    expect(windSv).toEqual({
      id: "10331",
      event: "Vind",
      level: "yellow",
      onset: "2026-11-27T06:00:00.000Z",
      ends: "2026-11-27T18:00:00.000Z",
      issued: "2026-11-26T17:45:00.000Z",
      area: "Södermanlands län",
      description: "Byar på 21-25 m/s.\n\nVad händer?: Träd kan falla och orsaka strömavbrott.",
      instruction: "Säkra lösa föremål utomhus.",
      web: "https://www.smhi.se/vader/prognoser-och-varningar/varningar-och-meddelanden",
    });

    const [waterSv] = warningsAt(warnings, JONKOPING, RECORDED_AT, "sv");
    expect(waterSv).toMatchObject({
      event: "Risk för vattenbrist",
      area: "Jönköpings län",
      description: "Låga flöden i Solgenån.",
      web: "https://www.smhi.se/vader/prognoser-och-varningar/varningar-och-meddelanden",
    });

    const [windEn] = warningsAt(warnings, NYKOPING, RECORDED_AT, "en");
    expect(warningsAt(warnings, NYKOPING, RECORDED_AT, "fi")).toEqual([windEn]);
    expect(warningsAt(warnings, NYKOPING, RECORDED_AT, "nb")).toEqual([windEn]);
    expect(windEn).toMatchObject({
      event: "Wind",
      area: "Södermanland County",
      web: "https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories",
    });
  });

  it("leaves out the end of a warning area that runs until further notice, and keeps it active", async () => {
    const { warnings } = await smhiWarnings.fetchWarnings(feed().ctx);
    const untilFurtherNotice = warnings.find((w) => w.area === "Jönköping County")!;
    expect(untilFurtherNotice).not.toHaveProperty("ends");
    expect(untilFurtherNotice.onset).toBe("2026-05-18T22:00:00.000Z");

    const muchLater = new Date("2027-06-01T00:00:00Z");
    expect(warningsAt(warnings, JONKOPING, muchLater).map((w) => w.event)).toEqual(["Risk for water shortage"]);

    const withNullEnd = edited(SODERMANLAND_WIND, (_warning, area) => {
      area.approximateEnd = null;
    });
    const [wind] = await warningsFor(withNullEnd, NYKOPING);
    expect(wind).not.toHaveProperty("ends");
  });

  it("takes the red warning level from the area's level code", async () => {
    const body = edited(SODERMANLAND_WIND, (_warning, area) => {
      area.warningLevel = { sv: "Röd", en: "Red", code: "RED" };
    });
    expect((await warningsFor(body, NYKOPING)).map((w) => w.level)).toEqual(["red"]);
  });

  it("uses the event description when an area has no descriptions", async () => {
    const body = edited(SODERMANLAND_WIND, (_warning, area) => {
      area.descriptions = [];
    });
    const [warning] = await warningsFor(body, NYKOPING);
    expect(warning!.description).toBe("Wind");
    expect(warning).not.toHaveProperty("instruction");
  });

  it("gives a place a warning only when the area's polygon contains it", async () => {
    expect((await warningsFor(EDITED, NYKOPING)).map((w) => w.event)).toEqual(["Wind"]);
    expect((await warningsFor(EDITED, UPPSALA)).map((w) => w.event)).toEqual(["Snow"]);
    expect(await warningsFor(EDITED, { lat: 59.3293, lon: 18.0686 })).toEqual([]);
  });

  it("covers every polygon of a MultiPolygon area", async () => {
    const body = edited(KALMAR_WATER, (_warning, area) => {
      area.warningLevel = { sv: "Gul", en: "Yellow", code: "YELLOW" };
      area.approximateEnd = "2026-11-28T00:00:00.000Z";
    });
    expect(await warningsFor(body, BORGHOLM)).toHaveLength(1);
    expect(await warningsFor(body, KALMAR)).toHaveLength(1);
  });

  it("excludes a hole's interior including any line between outer and hole rings, while keeping its boundary", async () => {
    const outer = [
      [16.0, 58.0],
      [18.0, 58.0],
      [18.0, 59.0],
      [16.0, 59.0],
      [16.0, 58.0],
    ];
    const hole = [
      [17.5, 58.75],
      [17.5, 58.25],
      [16.5, 58.25],
      [16.5, 58.75],
      [17.5, 58.75],
    ];
    const body = edited(SODERMANLAND_WIND, (_warning, area) => {
      area.area.geometry = { type: "Polygon", coordinates: [outer, hole] };
    });
    expect(await warningsFor(body, { lat: 58.375, lon: 16.75 })).toEqual([]);
    expect(await warningsFor(body, { lat: 58.250001, lon: 17.0 })).toEqual([]);
    expect((await warningsFor(body, { lat: 58.25, lon: 17.0 })).map((w) => w.event)).toEqual(["Wind"]);
    expect((await warningsFor(body, { lat: 58.25, lon: 16.5 })).map((w) => w.event)).toEqual(["Wind"]);
    expect((await warningsFor(body, { lat: 58.249999, lon: 17.0 })).map((w) => w.event)).toEqual(["Wind"]);
    expect(await warningsFor(body, KATRINEHOLM)).toHaveLength(1);
  });

  it("matches both SMHI warning areas at an exact shared edge or vertex without snapping", async () => {
    const west = [
      [16.0, 58.0],
      [17.0, 58.0],
      [17.0, 59.0],
      [16.0, 59.0],
      [16.0, 58.0],
    ];
    const east = [
      [17.0, 58.0],
      [17.0, 59.0],
      [18.0, 59.0],
      [18.0, 58.0],
      [17.0, 58.0],
    ];
    const parsed = JSON.parse(EDITED) as Json[];
    parsed.find((w) => w.id === SODERMANLAND_WIND)!.warningAreas[0].area.geometry = {
      type: "Polygon",
      coordinates: [west],
    };
    parsed.find((w) => w.event.code === "SNOW")!.warningAreas[0].area.geometry = {
      type: "Polygon",
      coordinates: [east],
    };
    const body = JSON.stringify(parsed);

    const eventsAt = async (lat: number, lon: number) => (await warningsFor(body, { lat, lon })).map((w) => w.event);
    expect(await eventsAt(58.5, 17.0)).toEqual(["Snow", "Wind"]);
    expect(await eventsAt(58.0, 17.0)).toEqual(["Snow", "Wind"]);
    expect(await eventsAt(58.5, 16.999999)).toEqual(["Wind"]);
    expect(await eventsAt(58.5, 17.000001)).toEqual(["Snow"]);
  });

  it.each(["WIND_SEA"])("leaves out the marine event %s", async (code) => {
    const body = edited(SODERMANLAND_WIND, (warning) => {
      warning.event.code = code;
    });
    expect(await warningsFor(body, NYKOPING)).toEqual([]);
  });

  it("keeps a high sea level warning, which is about the coast", async () => {
    const body = edited(SODERMANLAND_WIND, (warning) => {
      warning.event = { sv: "Högt vattenstånd", en: "High sea level", code: "HIGH_SEALEVEL" };
    });
    expect((await warningsFor(body, NYKOPING)).map((w) => w.event)).toEqual(["High sea level"]);
  });

});

describe("SMHI warnings feed: failures", () => {
  it.each([
    ["an HTML error page", "<html><body>Bad gateway</body></html>"],
    ["a response cut off", EDITED.slice(0, EDITED.length / 2)],
    ["an unknown level", edited(SODERMANLAND_WIND, (_w, area) => void (area.warningLevel.code = "PURPLE"))],
    ["a garbled time", edited(SODERMANLAND_WIND, (_w, area) => void (area.approximateStart = "Friday"))],
  ])("throws SourceUnavailableError for %s", async (_case, body) => {
    await expect(smhiWarnings.fetchWarnings(feed(body).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "smhi",
    });
  });

});
