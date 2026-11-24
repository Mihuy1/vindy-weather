import type { Coordinates } from "./types.ts";

export function roundCoordinates({ lat, lon }: Coordinates, decimals = 4): Coordinates {
  return { lat: roundTo(lat, decimals), lon: roundTo(lon, decimals) };
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor + 0;
}

export function userAgent(contact: string): string {
  return `VindyWeather/0.0 (${contact})`;
}
