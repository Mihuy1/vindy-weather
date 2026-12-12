import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import type { FetchContext } from "../types.ts";
import { WARNINGS_MAX_AGE } from "../warnings.ts";
import { dwdWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/brightsky-warnings/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, dir), "utf8");

interface SavedAlerts {
  alerts: Record<string, unknown>[];
  location: Record<string, unknown> | null;
}

const OBERSTAUFEN = fixture("severe.oberstaufen.json");
const OBERWIESENTHAL = fixture("moderate.oberwiesenthal.json");
const AALEN = fixture("minor.aalen.json");
const BERLIN = fixture("quiet.berlin.json");
const NORTH_ATLANTIC = fixture("north-atlantic.json");
const META = JSON.parse(fixture("severe.oberstaufen.meta.json")) as { recordedAt: string };
const RECORDED_AT = new Date(META.recordedAt);
const OBERSTAUFEN_COORDINATES = { lat: 47.5557, lon: 10.0224 };

const HEAVY_SNOWFALL_ID = "2.49.0.0.276.0.DWD.PVW.1796771220000.19d45c22-6a84-486f-bf59-15282643ab4f";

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

function answer(body = OBERSTAUFEN, status = 200) {
  return context(() => new Response(body, { status, headers: { "Content-Type": "application/json" } }));
}

function saved(body = OBERSTAUFEN): SavedAlerts {
  return JSON.parse(body) as SavedAlerts;
}

function withHeavySnowfall(edit: (alert: Record<string, unknown>) => void): string {
  const body = saved();
  edit(body.alerts.find((alert) => alert.alert_id === HEAVY_SNOWFALL_ID)!);
  return JSON.stringify(body);
}

describe("DWD warnings via Bright Sky", () => {
  it("asks Bright Sky's alerts about the rounded coordinates with the operator's User-Agent", async () => {
    const { ctx, calls } = answer();
    await dwdWarnings.fetchWarnings({ lat: 47.55574, lon: 10.02236 }, ctx);
    expect(calls.map((call) => call.url)).toEqual(["https://api.brightsky.dev/alerts?lat=47.5557&lon=10.0224"]);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
  });

  it("returns DWD's warning in DWD's English, verbatim, for the place's municipality", async () => {
    const sent = saved().alerts.find((alert) => alert.alert_id === HEAVY_SNOWFALL_ID)!;
    const result = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer().ctx);
    expect(result.source).toBe("dwd");
    expect(result.warnings.find((warning) => warning.id === HEAVY_SNOWFALL_ID)).toEqual({
      id: HEAVY_SNOWFALL_ID,
      event: "heavy snowfall",
      level: "red",
      onset: "2026-12-09T11:00:00.000Z",
      ends: "2026-12-11T17:00:00.000Z",
      issued: "2026-12-08T23:07:00.000Z",
      area: "Gemeinde Oberstaufen",
      description: sent.description_en,
      instruction: sent.instruction_en,
      web: "https://www.dwd.de/EN/weather/warnings/warnings_node.html",
    });
  });

  it("returns every warning DWD has for the place", async () => {
    const { warnings } = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer().ctx);
    expect(warnings.map((warning) => warning.id)).toEqual(saved().alerts.map((alert) => alert.alert_id));
  });

  it.each([
    [AALEN, "wind gusts", "minor", "yellow"],
    [OBERWIESENTHAL, "storm-force gusts", "moderate", "orange"],
    [OBERSTAUFEN, "heavy snowfall", "severe", "red"],
  ])("maps %#: the %s warning's %s severity to %s", async (body, event, _severity, level) => {
    const { warnings } = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer(body).ctx);
    expect(warnings.find((warning) => warning.event === event)!.level).toBe(level);
  });

  it("maps extreme severity to red", async () => {
    const body = withHeavySnowfall((alert) => {
      alert.severity = "extreme";
    });
    const { warnings } = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer(body).ctx);
    expect(warnings.find((warning) => warning.id === HEAVY_SNOWFALL_ID)!.level).toBe("red");
  });

  it("skips alerts whose status isn't actual", async () => {
    const body = withHeavySnowfall((alert) => {
      alert.status = "test";
    });
    const { warnings } = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer(body).ctx);
    expect(warnings.map((warning) => warning.id)).not.toContain(HEAVY_SNOWFALL_ID);
    expect(warnings).toHaveLength(saved().alerts.length - 1);
  });

  it("skips an all-clear, which isn't a warning", async () => {
    const body = withHeavySnowfall((alert) => {
      alert.response_type = "allclear";
    });
    const { warnings } = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer(body).ctx);
    expect(warnings.map((warning) => warning.id)).not.toContain(HEAVY_SNOWFALL_ID);
    expect(warnings).toHaveLength(saved().alerts.length - 1);
  });

  it("leaves out the end and the instruction when DWD sends none", async () => {
    const body = withHeavySnowfall((alert) => {
      alert.expires = null;
      alert.instruction_en = null;
    });
    const { warnings } = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer(body).ctx);
    const snowfall = warnings.find((warning) => warning.id === HEAVY_SNOWFALL_ID)!;
    expect(snowfall).not.toHaveProperty("ends");
    expect(snowfall).not.toHaveProperty("instruction");
  });

  it("returns no warnings for a place with none", async () => {
    const result = await dwdWarnings.fetchWarnings({ lat: 52.52, lon: 13.405 }, answer(BERLIN).ctx);
    expect(result).toMatchObject({ source: "dwd", fetchedAt: RECORDED_AT.toISOString(), warnings: [] });
  });

  it("returns no warnings for a place DWD doesn't cover", async () => {
    const result = await dwdWarnings.fetchWarnings({ lat: 30, lon: -40 }, answer(NORTH_ATLANTIC, 404).ctx);
    expect(result.warnings).toEqual([]);
  });

  it("expires WARNINGS_MAX_AGE after fetching, since Bright Sky sends no cache headers", async () => {
    const result = await dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer().ctx);
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBe(WARNINGS_MAX_AGE);
  });
});

describe("DWD warnings via Bright Sky: failures", () => {
  it.each([
    ["an HTML error page", "<html><body>Bad gateway</body></html>"],
    [
      "an unknown severity",
      withHeavySnowfall((alert) => {
        alert.severity = "catastrophic";
      }),
    ],
    [
      "a garbled time",
      withHeavySnowfall((alert) => {
        alert.onset = "noon";
      }),
    ],
    [
      "no municipality",
      JSON.stringify({ ...saved(), location: null }),
    ],
  ])("throws SourceUnavailableError for %s", async (_case, body) => {
    await expect(dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, answer(body).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "dwd",
    });
  });

  it("throws SourceUnavailableError when Bright Sky answers with an error status", async () => {
    const { ctx } = context(() => new Response("Service Unavailable", { status: 503 }));
    await expect(dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it("throws SourceUnavailableError for a 404 that isn't about DWD's coverage", async () => {
    const { ctx } = context(() => new Response('{"detail":"Not Found"}', { status: 404 }));
    await expect(dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it("throws SourceUnavailableError when Bright Sky can't be reached", async () => {
    const { ctx } = context(() => Promise.reject(new TypeError("fetch failed")));
    await expect(dwdWarnings.fetchWarnings(OBERSTAUFEN_COORDINATES, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
