import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import type { FetchContext } from "../types.ts";
import { WARNINGS_MAX_AGE } from "../warnings.ts";
import { nwsWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/nws-warnings/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, dir), "utf8");

const ANNAPOLIS = fixture("annapolis.json");
const META = JSON.parse(fixture("annapolis.meta.json")) as { recordedAt: string; headers: { expires: string } };
const RECORDED_AT = new Date(META.recordedAt);
const ANNAPOLIS_COORDINATES = { lat: 38.9784, lon: -76.4922 };

const HIGH_WIND_ID = "urn:oid:2.49.0.1.840.0.ba28cb0f7e413cef838267d5da6a44ed39cdbf5e.001.1";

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

function answer(body = ANNAPOLIS, headers: Record<string, string> = {}) {
  return context(() => new Response(body, { status: 200, headers: { "Content-Type": "application/geo+json", ...headers } }));
}

function editedHighWind(edit: (alert: string) => string): string {
  const start = ANNAPOLIS.indexOf(`"id": "${HIGH_WIND_ID}"`);
  const end = ANNAPOLIS.indexOf('"web":', start);
  return ANNAPOLIS.slice(0, start) + edit(ANNAPOLIS.slice(start, end)) + ANNAPOLIS.slice(end);
}

describe("NWS warnings", () => {
  it("asks about the rounded point with the operator's User-Agent", async () => {
    const { ctx, calls } = answer();
    await nwsWarnings.fetchWarnings({ lat: 38.97843, lon: -76.49218 }, ctx);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).origin + new URL(calls[0]!.url).pathname).toBe("https://api.weather.gov/alerts/active");
    expect(new URL(calls[0]!.url).searchParams.get("point")).toBe("38.9784,-76.4922");
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
  });

  it("returns the place's alerts in English, with the event verbatim", async () => {
    const result = await nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer().ctx);
    expect(result.source).toBe("nws");
    expect(result.warnings.map((w) => w.event)).toEqual([
      "High Wind Warning",
      "Coastal Flood Warning",
      "Coastal Flood Watch",
      "Wind Advisory",
    ]);
    expect(result.warnings[0]).toEqual({
      id: HIGH_WIND_ID,
      replaces: ["urn:oid:2.49.0.1.840.0.643dfb66b98776d9cc519686c424070f1aa3a7a4.001.1"],
      event: "High Wind Warning",
      level: "orange",
      onset: "2026-11-26T17:20:00.000Z",
      ends: "2026-11-27T00:00:00.000Z",
      issued: "2026-11-26T17:20:00.000Z",
      area: "Cecil; Southern Baltimore; Anne Arundel; Calvert; Southeast Harford",
      description: expect.stringMatching(/^\* WHAT\.\.\./),
      instruction: expect.stringMatching(/^People are urged to secure loose objects/),
      web: "http://www.weather.gov",
    });
  });

  it.each([
    ["boston.json", "Coastal Flood Advisory", "Minor", "yellow"],
    ["boston.json", "Wind Advisory", "Moderate", "yellow"],
    ["annapolis.json", "High Wind Warning", "Severe", "orange"],
    ["extreme.json", "High Wind Warning", "Extreme", "red"],
  ])("in %s, maps the %s's %s severity to %s", async (file, event, _severity, level) => {
    const { warnings } = await nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer(fixture(file)).ctx);
    expect(warnings.find((w) => w.event === event)!.level).toBe(level);
  });

  it("leaves out marine alerts for a point on the water", async () => {
    const { warnings } = await nwsWarnings.fetchWarnings(
      { lat: 37.5, lon: -76.1 },
      answer(fixture("chesapeake-bay.json")).ctx,
    );
    expect(warnings).toEqual([]);
  });

  it("uses the expiry time when an alert has no end time, and leaves out a missing instruction", async () => {
    const body = editedHighWind((alert) =>
      alert
        .replace('"ends": "2026-11-26T19:00:00-05:00"', '"ends": null')
        .replace('"expires": "2026-11-26T19:00:00-05:00"', '"expires": "2026-11-26T18:00:00-05:00"')
        .replace(/"instruction": "(?:[^"\\]|\\.)*"/, '"instruction": null'),
    );
    const { warnings } = await nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer(body).ctx);
    const highWind = warnings.find((w) => w.id === HIGH_WIND_ID)!;
    expect(highWind.ends).toBe("2026-11-26T23:00:00.000Z");
    expect(highWind).not.toHaveProperty("instruction");
  });

  it("leaves out test alerts, alerts of unknown severity and cancelled alerts", async () => {
    const asTest = editedHighWind((alert) => alert.replace('"status": "Actual"', '"status": "Test"'));
    const unknown = editedHighWind((alert) => alert.replace('"severity": "Severe"', '"severity": "Unknown"'));
    for (const body of [asTest, unknown]) {
      const { warnings } = await nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer(body).ctx);
      expect(warnings.map((w) => w.event)).not.toContain("High Wind Warning");
      expect(warnings).toHaveLength(3);
    }
    const cancelled = editedHighWind((alert) => alert.replace('"messageType": "Update"', '"messageType": "Cancel"'));
    const { warnings } = await nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer(cancelled).ctx);
    expect(warnings.map((w) => w.event)).not.toContain("High Wind Warning");
  });

  it("expires at NWS's Expires when it comes before WARNINGS_MAX_AGE", async () => {
    const result = await nwsWarnings.fetchWarnings(
      ANNAPOLIS_COORDINATES,
      answer(ANNAPOLIS, { Expires: META.headers.expires }).ctx,
    );
    expect(result.fetchedAt).toBe(RECORDED_AT.toISOString());
    expect(result.expiresAt).toBe(new Date(META.headers.expires).toISOString());
  });

  it("expires WARNINGS_MAX_AGE after fetching without an Expires header", async () => {
    const result = await nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer().ctx);
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBe(WARNINGS_MAX_AGE);
  });
});

describe("NWS warnings: failures", () => {
  it.each([
    ["an HTML error page", "<html><body>Bad gateway</body></html>"],
    ["an unknown severity", editedHighWind((alert) => alert.replace('"severity": "Severe"', '"severity": "Catastrophic"'))],
    ["a garbled time", editedHighWind((alert) => alert.replace('"sent": "2026-11-26T12:20:00-05:00"', '"sent": "noon"'))],
  ])("throws SourceUnavailableError for %s", async (_case, body) => {
    await expect(nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, answer(body).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "nws",
    });
  });

  it("throws SourceUnavailableError when NWS answers with an error status", async () => {
    const { ctx } = context(() => new Response("Service Unavailable", { status: 503 }));
    await expect(nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it("throws SourceUnavailableError when NWS can't be reached", async () => {
    const { ctx } = context(() => Promise.reject(new TypeError("fetch failed")));
    await expect(nwsWarnings.fetchWarnings(ANNAPOLIS_COORDINATES, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
