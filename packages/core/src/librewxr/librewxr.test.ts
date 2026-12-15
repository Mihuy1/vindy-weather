import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RADAR_MAX_AGE } from "../radar.ts";
import type { FetchContext } from "../types.ts";
import { LIBREWXR_RADAR_URL, librewxr } from "./librewxr.ts";

const dir = new URL("../../fixtures/librewxr/", import.meta.url);
const WEATHER_MAPS = readFileSync(new URL("weather-maps.json", dir), "utf8");
const RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("weather-maps.meta.json", dir), "utf8")) as { recordedAt: string }).recordedAt,
);

function makeCtx(respond: () => Response | Promise<Response> = () => new Response(WEATHER_MAPS, { status: 200 })) {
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

describe("LibreWXR radar adapter", () => {
  it("fetches weather-maps.json, keeps the last hour of observed frames oldest-to-newest, excludes nowcast, and builds 256px Universal Blue XYZ templates", async () => {
    const { ctx, calls } = makeCtx();
    const radar = await librewxr.fetchRadar(ctx);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(LIBREWXR_RADAR_URL);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");

    expect(radar).toEqual({
      source: "librewxr",
      tileSize: 256,
      attribution: {
        text: "LibreWXR, CC BY 4.0",
        url: "https://librewxr.net/",
      },
      fetchedAt: RECORDED_AT.toISOString(),
      expiresAt: new Date(RECORDED_AT.getTime() + RADAR_MAX_AGE).toISOString(),
      frames: [
        {
          time: "2026-12-15T12:40:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797338400/256/{z}/{x}/{y}/2/1_1.png",
        },
        {
          time: "2026-12-15T12:50:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797339000/256/{z}/{x}/{y}/2/1_1.png",
        },
        {
          time: "2026-12-15T13:00:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797339600/256/{z}/{x}/{y}/2/1_1.png",
        },
        {
          time: "2026-12-15T13:10:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797340200/256/{z}/{x}/{y}/2/1_1.png",
        },
        {
          time: "2026-12-15T13:20:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797340800/256/{z}/{x}/{y}/2/1_1.png",
        },
        {
          time: "2026-12-15T13:30:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797341400/256/{z}/{x}/{y}/2/1_1.png",
        },
        {
          time: "2026-12-15T13:40:00.000Z",
          urlTemplate: "https://api.librewxr.net/v2/radar/1797342000/256/{z}/{x}/{y}/2/1_1.png",
        },
      ],
    });
  });

  it("sorts unordered observed frames and normalizes a trailing slash on host", async () => {
    const unordered = JSON.stringify({
      host: "https://api.librewxr.net/",
      radar: {
        past: [
          { time: 1797342000, path: "/v2/radar/1797342000" },
          { time: 1797337800, path: "/v2/radar/1797337800" },
          { time: 1797338400, path: "/v2/radar/1797338400" },
        ],
      },
    });
    const { ctx } = makeCtx(() => new Response(unordered, { status: 200 }));
    const radar = await librewxr.fetchRadar(ctx);

    expect(radar.frames).toEqual([
      {
        time: "2026-12-15T12:40:00.000Z",
        urlTemplate: "https://api.librewxr.net/v2/radar/1797338400/256/{z}/{x}/{y}/2/1_1.png",
      },
      {
        time: "2026-12-15T13:40:00.000Z",
        urlTemplate: "https://api.librewxr.net/v2/radar/1797342000/256/{z}/{x}/{y}/2/1_1.png",
      },
    ]);
  });

  it.each([
    ["network failure", () => Promise.reject(new TypeError("fetch failed"))],
    ["HTTP 503", () => new Response("Service Unavailable", { status: 503 })],
    ["malformed JSON", () => new Response("{not json", { status: 200 })],
    ["missing host", () => new Response(JSON.stringify({ radar: { past: [{ time: 1797342000, path: "/v2/radar/1" }] } }))],
    ["missing radar.past", () => new Response(JSON.stringify({ host: "https://api.librewxr.net", radar: {} }))],
    [
      "empty observed frames with only nowcast present",
      () =>
        new Response(
          JSON.stringify({
            host: "https://api.librewxr.net",
            radar: { past: [], nowcast: [{ time: 1797342600, path: "/v2/radar/1797342600" }] },
          }),
        ),
    ],
  ])("throws SourceUnavailableError on %s", async (_label, respond) => {
    const { ctx } = makeCtx(respond);
    await expect(librewxr.fetchRadar(ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "librewxr",
    });
  });
});
