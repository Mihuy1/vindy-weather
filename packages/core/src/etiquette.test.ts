import { describe, expect, it } from "vitest";
import { roundCoordinates, userAgent } from "./etiquette.ts";

describe("roundCoordinates", () => {
  it("rounds to 4 decimals", () => {
    expect(roundCoordinates({ lat: 60.169856, lon: 24.938379 })).toEqual({ lat: 60.1699, lon: 24.9384 });
  });
});

describe("userAgent", () => {
  it("includes the operator's contact", () => {
    expect(userAgent("me@example.com")).toBe("VindyWeather/0.0 (me@example.com)");
  });
});
