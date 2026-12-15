import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RADAR_MAX_AGE } from "../radar.ts";
import type { FetchContext } from "../types.ts";
import { FMI_RADAR_URL, fmiRadar } from "./radar.ts";

const dir = new URL("../../fixtures/fmi-radar/", import.meta.url);
const CAPABILITIES = readFileSync(new URL("capabilities.xml", dir), "utf8");
const RECORDED_AT = new Date(
  (JSON.parse(readFileSync(new URL("capabilities.meta.json", dir), "utf8")) as { recordedAt: string }).recordedAt,
);

function makeCtx(respond: () => Response | Promise<Response> = () => new Response(CAPABILITIES, { status: 200 })) {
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

function capabilities(layer: string, dimension: string | undefined) {
  const time = dimension === undefined ? "" : `<Dimension name="time" default="current" units="ISO8601">${dimension}</Dimension>`;
  return `<WMS_Capabilities><Capability><Layer><Layer><Name>${layer}</Name>${time}</Layer></Layer></Capability></WMS_Capabilities>`;
}

function frameTimes(radar: { frames: { time: string }[] }) {
  return radar.frames.map((frame) => frame.time);
}

describe("FMI radar adapter", () => {
  it("reads the suomi_rr_eureffin time range from GetCapabilities and keeps the last hour of 5-minute frames, oldest to newest, as 256px EPSG:3857 GetMap templates", async () => {
    const { ctx, calls } = makeCtx();
    const radar = await fmiRadar.fetchRadar(ctx);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(FMI_RADAR_URL);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
    expect(radar).toMatchObject({
      source: "fmi",
      tileSize: 256,
      attribution: {
        text: "Finnish Meteorological Institute, CC BY 4.0",
        url: "https://en.ilmatieteenlaitos.fi/open-data-licence",
      },
      fetchedAt: RECORDED_AT.toISOString(),
      expiresAt: new Date(RECORDED_AT.getTime() + RADAR_MAX_AGE).toISOString(),
    });
    expect(frameTimes(radar)).toHaveLength(13);
    expect(radar.frames[0]).toEqual({
      time: "2026-12-15T12:45:00.000Z",
      urlTemplate:
        "https://openwms.fmi.fi/geoserver/Radar/wms?service=WMS&version=1.3.0&request=GetMap&layers=Radar:suomi_rr_eureffin&styles=&format=image/png&transparent=true&crs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}&time=2026-12-15T12:45:00.000Z",
    });
    expect(radar.frames.at(-1)!.time).toBe("2026-12-15T13:45:00.000Z");
  });

  it("handles comma-separated timestamps mixed with ranges, in any order, for the layer's own dimension only", async () => {
    const xml = `<Layer><Name>suomi_rr24h_eureffin</Name><Dimension name="time">2020-01-01T00:00:00Z</Dimension></Layer>${capabilities(
      "Radar:suomi_rr_eureffin",
      "2026-12-15T13:45:00Z,2026-12-14T00:00:00Z,2026-12-15T12:30:00Z/2026-12-15T12:50:00Z/PT10M,2026-12-15T13:10:00Z",
    )}`;
    const radar = await fmiRadar.fetchRadar(makeCtx(() => new Response(xml)).ctx);
    expect(frameTimes(radar)).toEqual([
      "2026-12-15T12:50:00.000Z",
      "2026-12-15T13:10:00.000Z",
      "2026-12-15T13:45:00.000Z",
    ]);
  });

  it.each([
    ["network failure", () => Promise.reject(new TypeError("fetch failed"))],
    ["HTTP 503", () => new Response("Service Unavailable", { status: 503 })],
    ["a response that isn't capabilities", () => new Response("<html>Maintenance</html>")],
    ["a missing radar layer", () => new Response(capabilities("suomi_rr24h_eureffin", "2026-12-15T13:45:00Z/2026-12-15T13:45:00Z/PT5M"))],
    ["a layer without a time dimension", () => new Response(capabilities("suomi_rr_eureffin", undefined))],
    ["an empty time dimension", () => new Response(capabilities("suomi_rr_eureffin", "  "))],
    ["a malformed time range", () => new Response(capabilities("suomi_rr_eureffin", "yesterday/today/PT5M"))],
    ["a malformed time step", () => new Response(capabilities("suomi_rr_eureffin", "2026-12-15T13:00:00Z/2026-12-15T13:45:00Z/5min"))],
  ])("throws SourceUnavailableError on %s", async (_label, respond) => {
    await expect(fmiRadar.fetchRadar(makeCtx(respond).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "fmi",
    });
  });
});
