import type { SummaryDescription } from "@vindy/core";
import { describe, expect, it } from "vitest";
import { renderEnglish } from "./english.ts";
import type { SummaryRenderContext } from "./renderer.ts";

const context: SummaryRenderContext = {
  clockHour: (isoTime) => isoTime,
  degrees: (celsius) => `${Math.round(celsius)}°`,
  windSpeed: (ms) => `${Math.round(ms)} m/s`,
};

describe("renderEnglish", () => {
  it("omits the trailing temperature sentence when omitTemperature is set and keeps it by default", () => {
    const daySummary: SummaryDescription = {
      span: "day",
      clauses: [
        {
          kind: "precipitation",
          condition: "rain",
          chance: "plain",
          start: { kind: "day-part", part: "afternoon", tomorrow: false },
          end: { kind: "day-part", part: "evening", tomorrow: false },
        },
      ],
      temperature: { kind: "range", highCelsius: 12, lowCelsius: 4 },
    };

    expect(renderEnglish(daySummary, context)).toBe(
      "Rain from the afternoon into the evening. High 12°, low 4°.",
    );
    expect(renderEnglish(daySummary, context, { omitTemperature: true })).toBe(
      "Rain from the afternoon into the evening.",
    );
  });
});
