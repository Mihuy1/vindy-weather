import type { RadarFrame, SourceRadar } from "../types.ts";
import { FMI_ATTRIBUTION } from "./attribution.ts";

export const FMI_RADAR_TILE_SIZE = 256;
export const FMI_RADAR_LAYER = "suomi_rr_eureffin";
export const FMI_RADAR_WMS_URL = "https://openwms.fmi.fi/geoserver/Radar/wms";

const RADAR_WINDOW_MS = 60 * 60 * 1000;
const MIN_STEP_MS = 60 * 1000;

export interface FmiRadarTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

export function fmiRadarTileUrlTemplate(time: string): string {
  return (
    `${FMI_RADAR_WMS_URL}?service=WMS&version=1.3.0&request=GetMap&layers=Radar:${FMI_RADAR_LAYER}` +
    `&styles=&format=image/png&transparent=true&crs=EPSG:3857&width=${FMI_RADAR_TILE_SIZE}` +
    `&height=${FMI_RADAR_TILE_SIZE}&bbox={bbox-epsg-3857}&time=${time}`
  );
}
function layerTimeDimension(xml: string): string {
  let nameStart = xml.indexOf(`<Name>${FMI_RADAR_LAYER}</Name>`);
  if (nameStart === -1) nameStart = xml.indexOf(`<Name>Radar:${FMI_RADAR_LAYER}</Name>`);
  if (nameStart === -1) throw new Error(`FMI capabilities have no ${FMI_RADAR_LAYER} layer`);
  const layerEnd = xml.indexOf("</Layer>", nameStart);
  let searchFrom = nameStart;
  while (true) {
    const tagStart = xml.indexOf("<Dimension", searchFrom);
    if (tagStart === -1 || (layerEnd !== -1 && tagStart > layerEnd)) {
      throw new Error(`FMI ${FMI_RADAR_LAYER} layer has no time dimension`);
    }
    const tagEnd = xml.indexOf(">", tagStart);
    if (tagEnd === -1) throw new Error("FMI capabilities are truncated");
    searchFrom = tagEnd;
    const tag = xml.slice(tagStart, tagEnd);
    if (!/\bname\s*=\s*["']time["']/i.test(tag)) continue;
    if (xml.charCodeAt(tagEnd - 1) === 47) throw new Error("FMI time dimension is empty");
    const close = xml.indexOf("</Dimension>", tagEnd);
    if (close === -1) throw new Error("FMI capabilities are truncated");
    return xml.slice(tagEnd + 1, close).trim();
  }
}

function parseTimestamp(text: string): number {
  const value = text.trim();
  if (!value.endsWith("Z")) throw new Error(`FMI time is not UTC: ${value}`);
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`FMI time is invalid: ${value}`);
  return ms;
}

function parsePeriod(text: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(text.trim());
  if (!match || !(match[1] || match[2] || match[3])) throw new Error(`FMI time step is invalid: ${text}`);
  const ms = (Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)) * 1000;
  if (ms < MIN_STEP_MS) throw new Error(`FMI time step is too short: ${text}`);
  return ms;
}
function parseTimes(dimension: string): number[] {
  if (dimension.length === 0) throw new Error("FMI time dimension is empty");
  const entries: { start: number; end: number; step: number }[] = [];
  let latest = -Infinity;
  for (const item of dimension.split(",")) {
    const parts = item.split("/");
    if (parts.length === 1) {
      const ms = parseTimestamp(parts[0]!);
      entries.push({ start: ms, end: ms, step: RADAR_WINDOW_MS });
      latest = Math.max(latest, ms);
    } else if (parts.length === 3) {
      const start = parseTimestamp(parts[0]!);
      const end = parseTimestamp(parts[1]!);
      if (end < start) throw new Error(`FMI time range is reversed: ${item}`);
      entries.push({ start, end, step: parsePeriod(parts[2]!) });
      latest = Math.max(latest, end);
    } else {
      throw new Error(`FMI time entry is malformed: ${item}`);
    }
  }
  const cutoff = latest - RADAR_WINDOW_MS;
  const times = new Set<number>();
  for (const { start, end, step } of entries) {
    const first = start >= cutoff ? start : start + Math.ceil((cutoff - start) / step) * step;
    for (let ms = first; ms <= end; ms += step) times.add(ms);
  }
  return [...times].sort((a, b) => a - b);
}

export function parseFmiRadar(xml: string, times: FmiRadarTimes): SourceRadar {
  const observed = parseTimes(layerTimeDimension(xml));
  if (observed.length === 0) throw new Error("FMI has no observed radar frames");
  const frames: RadarFrame[] = observed.map((ms) => {
    const time = new Date(ms).toISOString();
    return { time, urlTemplate: fmiRadarTileUrlTemplate(time) };
  });
  return {
    source: "fmi",
    frames,
    tileSize: FMI_RADAR_TILE_SIZE,
    attribution: FMI_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}
