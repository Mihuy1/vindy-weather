import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour, type Fixture } from "./test/fixtures.ts";
import { renderApp, type RenderAppOptions } from "./test/harness.tsx";

const HOUR_MS = 60 * 60 * 1000;

const HELSINKI: Place = {
  id: "place-helsinki",
  name: "Helsinki",
  region: "Uusimaa",
  country: "FI",
  countryName: "Finland",
  coordinates: { lat: 60.1695, lon: 24.9355 },
  timeZone: "Europe/Helsinki",
  source: "fmi",
  openMeteoId: "658225",
};

const SPRINGFIELD: Place = {
  id: "place-springfield",
  name: "Springfield",
  region: "Missouri",
  country: "US",
  countryName: "United States",
  coordinates: { lat: 37.2153, lon: -93.2982 },
  timeZone: "America/Chicago",
  source: "nws",
  openMeteoId: "4409896",
};

const SNOW = 58;
const RAIN = 38;
const THUNDERSHOWERS = 71;
const OVERCAST = 7;
const FOG = 9;

type FmiValues = Partial<
  Record<"SmartSymbol" | "Precipitation1h" | "PoP" | "Temperature" | "WindSpeedMS" | "HourlyMaximumGust", number>
>;

function fmiHours(start: string, temperature: number, override: (hour: number) => FmiValues | undefined): Fixture {
  const startMs = Date.parse(start);
  let fixture = FIXTURES.fmi;
  for (let hour = 0; hour < 48; hour += 1) {
    const iso = new Date(startMs + hour * HOUR_MS).toISOString().replace(".000Z", "Z");
    const values = {
      SmartSymbol: OVERCAST,
      Precipitation1h: 0,
      PoP: 0,
      Temperature: temperature,
      WindSpeedMS: 5,
      HourlyMaximumGust: 8,
      ...override(hour),
    };
    fixture = withFmiHour(fixture, iso, values);
  }
  return fixture;
}

const SNOW_THIS_EVENING = fmiHours("2026-11-24T18:00:00Z", -5, (hour) => {
  if (hour < 3) return { SmartSymbol: SNOW, Precipitation1h: 0.8, PoP: 90 };
  return hour === 8 ? { Temperature: -8 } : undefined;
});

const RAIN_FROM_NOON = fmiHours("2026-11-24T05:00:00Z", 4, (hour) => {
  if (hour < 5 || hour >= 13) return undefined;
  return { SmartSymbol: RAIN, Precipitation1h: 1.2, PoP: 80, ...(hour === 8 ? { Temperature: 7 } : {}) };
});

const WINDY_AFTERNOON = fmiHours("2026-11-24T08:00:00Z", 4, (hour) =>
  hour >= 4 && hour < 8 ? { WindSpeedMS: 13, HourlyMaximumGust: hour === 6 ? 19 : 16 } : undefined,
);

const THUNDERSHOWERS_ON_AND_OFF = fmiHours("2026-11-24T13:00:00Z", 6, (hour) => {
  if (hour === 1) return { Temperature: 8 };
  if (hour === 3 || hour === 5 || hour === 6 || hour === 9 || hour === 10) {
    return { SmartSymbol: THUNDERSHOWERS, Precipitation1h: 1.4, PoP: 50 };
  }
  return undefined;
});

const FOG_THIS_MORNING_AND_EVENING = fmiHours("2026-11-24T05:00:00Z", 4, (hour) =>
  hour < 5 || hour === 14 || hour === 15 ? { SmartSymbol: FOG } : undefined,
);

const RAIN_TODAY_AND_LATE_TONIGHT = fmiHours("2026-11-25T01:00:00Z", 4, (hour) => {
  if (hour === 2) return { Temperature: 2 };
  if (hour >= 4 && hour <= 16) return { SmartSymbol: RAIN, Precipitation1h: 1.2, PoP: 80 };
  if (hour === 21 || hour === 22) return { SmartSymbol: RAIN, Precipitation1h: 0.4, PoP: 40 };
  return undefined;
});

async function openPlace(place: Place, options: RenderAppOptions = {}, currentConditions = "Current conditions") {
  const app = await renderApp({
    timeZone: place.timeZone,
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places: [place], lastViewedPlaceId: place.id } },
  });
  const current = await screen.findByLabelText(currentConditions);
  return { app, current };
}

function summaryUnder(current: HTMLElement): string | null {
  const next = current.nextElementSibling;
  return next?.classList.contains("summary") ? next.textContent : null;
}

describe("forecast summary", () => {
  it("says when snow falling now stops, in a 24-hour locale's clock style, with tonight's low", async () => {
    const { current } = await openPlace(HELSINKI, {
      now: "2026-11-24T18:20:00Z",
      language: "en-GB",
      responses: { fmi: SNOW_THIS_EVENING },
    });

    expect(summaryUnder(current)).toMatch(/^Snow until around 23:00, then cloudy\. Low [\u2212-]8\u00b0\.$/);
  });

  it("leads with the sky before rain that starts later and says when the rain starts and stops, with today's high", async () => {
    const { current } = await openPlace(HELSINKI, {
      now: "2026-11-24T05:00:00Z",
      responses: { fmi: RAIN_FROM_NOON },
    });

    expect(summaryUnder(current)).toBe("Cloudy this morning, rain from around 12 PM into the evening. High 7\u00b0.");
  });

  it("calls the night under way overnight and the next night late tonight", async () => {
    const { current } = await openPlace(HELSINKI, {
      now: "2026-11-25T01:30:00Z",
      responses: { fmi: RAIN_TODAY_AND_LATE_TONIGHT },
    });

    expect(summaryUnder(current)).toBe(
      "Cloudy overnight, rain from around 7 AM into the evening. Chance of rain late tonight. Low 2\u00b0.",
    );
  });

  it("gives a windy day's top gust in the user's wind speed unit", async () => {
    const { current } = await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      language: "en-US",
      responses: { fmi: WINDY_AFTERNOON },
    });

    expect(summaryUnder(current)).toBe("Cloudy for the next 24 hours. Windy, gusts up to 43 mph. High 39\u00b0.");
  });

  it("words on-and-off thundershowers after a leading sky as a chance of them", async () => {
    const { current } = await openPlace(HELSINKI, {
      now: "2026-11-24T13:00:00Z",
      responses: { fmi: THUNDERSHOWERS_ON_AND_OFF },
    });

    expect(summaryUnder(current)).toBe(
      "Cloudy this afternoon, with a chance of thundershowers on and off from around 6 PM through the night. High 8\u00b0.",
    );
  });

  it("still gives a later fog spell, as again, after a foggy sky", async () => {
    const { current } = await openPlace(HELSINKI, {
      now: "2026-11-24T05:00:00Z",
      responses: { fmi: FOG_THIS_MORNING_AND_EVENING },
    });

    expect(summaryUnder(current)).toBe("Foggy this morning, cloudy from around 12 PM. Fog again this evening. High 4\u00b0.");
  });

  it("gives an imperial place's temperature in \u00b0F", async () => {
    const { current } = await openPlace(SPRINGFIELD, { language: "en-US" });

    expect(summaryUnder(current)).toBe("Clear for the next 24 hours. Low 48\u00b0.");
  });

  it("shows no forecast summary in the Finnish UI language, which has no wording yet", async () => {
    await openPlace(
      HELSINKI,
      { now: "2026-11-24T18:20:00Z", language: "fi-FI", responses: { fmi: SNOW_THIS_EVENING } },
      "S\u00e4\u00e4 nyt",
    );

    expect(document.querySelector(".summary")).toBeNull();
  });

  it("shows no forecast summary for a cached forecast offline once fewer than 6 hours of it are left", async () => {
    const { app, current } = await openPlace(HELSINKI, { now: "2026-11-24T08:00:00Z" });
    expect(summaryUnder(current)).not.toBeNull();

    app.setOffline(true);
    app.clock.advance(43 * HOUR_MS);
    await app.remount();

    const later = await screen.findByLabelText("Current conditions");
    expect(summaryUnder(later)).toBeNull();
  });
});
