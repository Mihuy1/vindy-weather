import { describe, expect, it } from "vitest";
import { roundCoordinates, userAgent } from "./etiquette.ts";

describe("roundCoordinates", () => {
  it("rounds to 4 decimals by default", () => {
    expect(roundCoordinates({ lat: 60.169856, lon: 24.938379 })).toEqual({ lat: 60.1699, lon: 24.9384 });
  });

  it("rounds to 2 decimals when requested and normalizes -0 to 0", () => {
    expect(roundCoordinates({ lat: 60.169856, lon: 24.938379 }, 2)).toEqual({ lat: 60.17, lon: 24.94 });
    expect(Object.is(roundCoordinates({ lat: -0.001, lon: -0.004 }, 2).lat, 0)).toBe(true);
    expect(Object.is(roundCoordinates({ lat: -0.001, lon: -0.004 }, 2).lon, 0)).toBe(true);
  });
});

describe("userAgent", () => {
  it("includes the operator's contact", () => {
    expect(userAgent("me@example.com")).toBe("VindyWeather/0.0 (me@example.com)");
  });
});
