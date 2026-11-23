import { describe, expect, it } from "vitest";
import { severity } from "./conditions.ts";

describe("condition severity", () => {
  it("ranks intensity above type", () => {
    expect(severity("heavy-rain")).toBeGreaterThan(severity("snow"));
    expect(severity("rain")).toBeGreaterThan(severity("light-snow"));
  });

  it("ranks snow above sleet above rain at the same intensity", () => {
    expect(severity("light-snow")).toBeGreaterThan(severity("light-sleet"));
    expect(severity("light-sleet")).toBeGreaterThan(severity("light-rain"));
  });

  it("ranks hail, ice and thunder above all other precipitation", () => {
    for (const hazard of ["hail-showers", "freezing-drizzle", "freezing-rain", "thundershowers"] as const) {
      expect(severity(hazard)).toBeGreaterThan(severity("heavy-snow"));
    }
    expect(severity("thundershowers")).toBeGreaterThan(severity("freezing-rain"));
  });
});
