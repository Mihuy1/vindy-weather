import { describe, expect, it } from "vitest";
import { mapWmoCode } from "./wmo.ts";

describe("Open-Meteo WMO source symbols", () => {
  it("maps WMO codes to conditions", () => {
    expect(mapWmoCode(2)).toBe("partly-cloudy");
    expect(mapWmoCode(73)).toBe("snow");
    expect(mapWmoCode(96)).toBe("thundershowers");
  });

  it("rejects undocumented codes", () => {
    for (const code of [4, 50, 101, 1.5, NaN]) {
      expect(() => mapWmoCode(code), String(code)).toThrow();
    }
  });
});
