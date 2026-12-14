import { describe, expect, it } from "vitest";
import { mapSmartSymbol } from "./smartSymbol.ts";

describe("SmartSymbol source symbols", () => {
  it("maps a day code and its night code (+100) to the same condition", () => {
    expect(mapSmartSymbol(37)).toEqual({ condition: "light-rain", isDaylight: true });
    expect(mapSmartSymbol(137)).toEqual({ condition: "light-rain", isDaylight: false });
  });

  it("rejects undocumented codes", () => {
    for (const code of [0, 3, 201, 1.5, NaN]) {
      expect(() => mapSmartSymbol(code), String(code)).toThrow();
    }
  });
});
