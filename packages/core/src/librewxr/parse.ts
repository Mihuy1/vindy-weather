import type { RadarFrame, SourceRadar } from "../types.ts";
import { LIBREWXR_ATTRIBUTION } from "./attribution.ts";

export const LIBREWXR_TILE_SIZE = 256;

const RADAR_WINDOW_MS = 60 * 60 * 1000;
const UNIVERSAL_BLUE_SCHEME = 2;

export interface LibreWxrRadarTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFrame(entry: unknown, host: string): { timeMs: number; frame: RadarFrame } {
  if (!isRecord(entry)) {
    throw new Error("LibreWXR frame entry is not an object");
  }
  const { time, path } = entry;
  if (typeof time !== "number" || !Number.isFinite(time)) {
    throw new Error(`LibreWXR frame has invalid time: ${String(time)}`);
  }
  if (typeof path !== "string" || path.trim().length === 0) {
    throw new Error("LibreWXR frame has missing path");
  }
  const timeMs = time * 1000;
  const date = new Date(timeMs);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`LibreWXR frame has out-of-range time: ${String(time)}`);
  }
  const trimmedPath = path.trim();
  const normalizedPath = (trimmedPath.startsWith("/") ? trimmedPath : `/${trimmedPath}`).replace(/\/+$/, "");
  return {
    timeMs,
    frame: {
      time: date.toISOString(),
      urlTemplate: `${host}${normalizedPath}/${LIBREWXR_TILE_SIZE}/{z}/{x}/{y}/${UNIVERSAL_BLUE_SCHEME}/1_1.png`,
    },
  };
}

export function parseLibreWxrRadar(json: string, times: LibreWxrRadarTimes): SourceRadar {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) {
    throw new Error("LibreWXR response is not an object");
  }
  if (typeof parsed.host !== "string" || parsed.host.trim().length === 0) {
    throw new Error("LibreWXR response has no host");
  }
  const host = parsed.host.trim().replace(/\/+$/, "");
  let hostUrl: URL;
  try {
    hostUrl = new URL(host);
  } catch {
    throw new Error(`LibreWXR response has invalid host: ${host}`);
  }
  if (hostUrl.protocol !== "https:") {
    throw new Error(`LibreWXR host must use https: ${host}`);
  }

  if (!isRecord(parsed.radar) || !Array.isArray(parsed.radar.past)) {
    throw new Error("LibreWXR response has no radar.past array");
  }

  const parsedFrames = parsed.radar.past.map((entry) => parseFrame(entry, host));
  if (parsedFrames.length === 0) {
    throw new Error("LibreWXR response has no observed radar frames");
  }

  parsedFrames.sort((a, b) => a.timeMs - b.timeMs);
  const latestMs = parsedFrames[parsedFrames.length - 1]!.timeMs;
  const cutoffMs = latestMs - RADAR_WINDOW_MS;
  const seen = new Set<number>();
  const frames: RadarFrame[] = [];
  for (const item of parsedFrames) {
    if (item.timeMs < cutoffMs || seen.has(item.timeMs)) continue;
    seen.add(item.timeMs);
    frames.push(item.frame);
  }

  return {
    source: "librewxr",
    frames,
    tileSize: LIBREWXR_TILE_SIZE,
    attribution: LIBREWXR_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}
