import type { Coordinates } from "./types.ts";

/** Coordinates are rounded to 4 decimals before fetching and caching (MET Norway rejects more). */
export function roundCoordinates({ lat, lon }: Coordinates): Coordinates {
  return { lat: round4(lat), lon: round4(lon) };
}

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/** The User-Agent sent to every source, built from the operator's CONTACT setting. */
export function userAgent(contact: string): string {
  return `VindyWeather/0.0 (${contact})`;
}
