import type { Coordinates } from "./types.ts";

export function roundCoordinates({ lat, lon }: Coordinates): Coordinates {
  return { lat: round4(lat), lon: round4(lon) };
}

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

export function userAgent(contact: string): string {
  return `VindyWeather/0.0 (${contact})`;
}
