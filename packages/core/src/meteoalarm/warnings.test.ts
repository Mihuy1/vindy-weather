import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import type { Coordinates, FetchContext } from "../types.ts";
import { WARNINGS_MAX_AGE, warningsAt } from "../warnings.ts";
import { METEOALARM_WARNINGS } from "./warnings.ts";

const dir = new URL("../../fixtures/meteoalarm/", import.meta.url);
const FEED = readFileSync(new URL("feeds-estonia.json", dir), "utf8");
const META = JSON.parse(readFileSync(new URL("feeds-estonia.meta.json", dir), "utf8")) as { recordedAt: string };
const RECORDED_AT = new Date(META.recordedAt);

const KARDLA: Coordinates = { lat: 58.9978, lon: 22.7492 };
const HAAPSALU: Coordinates = { lat: 58.9431, lon: 23.5414 };
const TALLINN: Coordinates = { lat: 59.437, lon: 24.7536 };

const HIIU_SNOW = "2.49.0.0.233.0.20261212041647.9904";
const HIIU_ALL_CLEAR = "2.49.0.0.233.0.20261210072013.9831";

const estonia = METEOALARM_WARNINGS.find((adapter) => adapter.id === "meteoalarm-ee")!;

type Json = Record<string, any>;

function feed(body = FEED) {
  const calls: { url: string; headers: Headers }[] = [];
  const ctx: FetchContext = {
    fetch: async (input, init) => {
      calls.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
    },
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => RECORDED_AT,
  };
  return { ctx, calls };
}

function edited(identifier: string, edit: (alert: Json, info: Json) => void): string {
  const body = JSON.parse(FEED) as { warnings: { alert: Json }[] };
  const { alert } = body.warnings.find((warning) => warning.alert.identifier === identifier)!;
  edit(alert, alert.info.find((info: Json) => info.language === "en-GB"));
  return JSON.stringify(body);
}

async function warningsFor(body: string, coordinates: Coordinates, now = RECORDED_AT) {
  const { warnings } = await estonia.fetchWarnings(feed(body).ctx);
  return warningsAt(warnings, coordinates, now);
}

describe("MeteoAlarm warnings for Estonia", () => {
  it("asks for MeteoAlarm's Estonian JSON feed with the operator's User-Agent, and expires WARNINGS_MAX_AGE after fetching", async () => {
    const { ctx, calls } = feed();
    const result = await estonia.fetchWarnings(ctx);
    expect(calls.map((call) => call.url)).toEqual(["https://feeds.meteoalarm.org/api/v1/warnings/feeds-estonia"]);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
    expect(result.source).toBe("meteoalarm-ee");
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBe(WARNINGS_MAX_AGE);
  });

  it("returns one warning per county from the English info, leaving out sea, lake and port areas and green all-clears", async () => {
    const { warnings } = await estonia.fetchWarnings(feed().ctx);
    expect(warnings.map((w) => [w.event, w.level, w.area])).toEqual([
      ["Snow Level 1", "yellow", "Hiiu county"],
      ["Snowstorm Level 1", "yellow", "Hiiu county"],
    ]);
    expect(warnings[0]).toEqual({
      id: HIIU_SNOW,
      replaces: ["2.49.0.0.233.0.20261211121642.9904"],
      event: "Snow Level 1",
      level: "yellow",
      onset: "2026-12-12T04:00:00.000Z",
      ends: "2026-12-13T05:00:00.000Z",
      issued: "2026-12-12T04:16:47.000Z",
      area: "Hiiu county",
      description: "Heavy snowfall!",
      instruction: "https://www.rescue.ee/en",
      web: "https://www.ilmateenistus.ee/ilm/prognoosid/hoiatused/",
      polygons: [expect.any(Array), expect.any(Array)],
    });
  });

  it("gives a place the warnings of the county it is in until they end, and none from a sea area around it", async () => {
    expect((await warningsFor(FEED, KARDLA)).map((w) => w.event)).toEqual(["Snow Level 1", "Snowstorm Level 1"]);
    expect(await warningsFor(FEED, HAAPSALU)).toEqual([]);
    expect(await warningsFor(FEED, TALLINN)).toEqual([]);
    expect(await warningsFor(FEED, KARDLA, new Date("2026-12-13T05:00:00Z"))).toEqual([]);
  });

  it.each([
    ["3; orange; Severe", "orange"],
    ["4; red; Extreme", "red"],
  ])("takes the level from the leading number of awareness_level %j", async (value, level) => {
    const body = edited(HIIU_SNOW, (_alert, info) => {
      info.parameter[0].value = value;
    });
    expect((await warningsFor(body, KARDLA)).map((w) => [w.event, w.level])).toEqual([
      ["Snow Level 1", level],
      ["Snowstorm Level 1", "yellow"],
    ]);
  });

  it.each(["5; purple; Unknown", "Yellow"])("fails to parse an unknown awareness_level %j", async (value) => {
    const body = edited(HIIU_SNOW, (_alert, info) => {
      info.parameter[0].value = value;
    });
    await expect(estonia.fetchWarnings(feed(body).ctx)).rejects.toThrow(SourceUnavailableError);
  });

  it("drops the warning a green all-clear refers to", async () => {
    const body = edited(HIIU_ALL_CLEAR, (alert) => {
      alert.references = `synopt@envir.ee,${HIIU_SNOW},2026-12-12T04:16:47+00:00`;
    });
    expect((await warningsFor(body, KARDLA)).map((w) => w.event)).toEqual(["Snowstorm Level 1"]);
  });

  it("drops a cancelled warning even when the Cancel alert has no info block", async () => {
    const body = edited(HIIU_ALL_CLEAR, (alert) => {
      alert.msgType = "Cancel";
      alert.references = `synopt@envir.ee,${HIIU_SNOW},2026-12-12T04:16:47+00:00`;
      delete alert.info;
    });
    expect((await warningsFor(body, KARDLA)).map((w) => w.event)).toEqual(["Snowstorm Level 1"]);
  });

  it("skips alerts whose status is not Actual", async () => {
    const body = edited(HIIU_SNOW, (alert) => {
      alert.status = "Test";
    });
    expect((await warningsFor(body, KARDLA)).map((w) => w.event)).toEqual(["Snowstorm Level 1"]);
  });

  it("throws SourceUnavailableError on an HTTP error or garbled response", async () => {
    const failedCtx: FetchContext = {
      ...feed().ctx,
      fetch: async () => new Response("Bad gateway", { status: 502 }),
    };
    await expect(estonia.fetchWarnings(failedCtx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "meteoalarm-ee",
    });
    await expect(estonia.fetchWarnings(feed("<html>Maintenance</html>").ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "meteoalarm-ee",
    });
  });
});
