import type { RadarSourceId } from "./types.ts";

export const RADAR_MAX_AGE = 5 * 60 * 1000;

export const RADAR_SOURCE_NAMES: Readonly<Record<RadarSourceId, string>> = {
  fmi: "FMI",
  librewxr: "LibreWXR",
};
