import { act, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
const CLEAR_DAY = 1;
const CLEAR_NIGHT = 101;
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
  if (hour === 2) return { Temperature: 7 };
  if (hour >= 4 && hour <= 16) return { SmartSymbol: RAIN, Precipitation1h: 1.2, PoP: 80 };
  if (hour === 21 || hour === 22) return { SmartSymbol: RAIN, Precipitation1h: 0.4, PoP: 40 };
  return undefined;
});

const TOMORROW_MORNING_RAIN = fmiHours("2026-11-24T08:00:00Z", 4, (hour) => {
  if (hour === 14) return { Temperature: -1 };
  if (hour >= 20 && hour < 26) return { SmartSymbol: RAIN, Precipitation1h: 1.2, PoP: 80 };
  if (hour === 28) return { Temperature: 7 };
  if (hour === 34) return { Temperature: 2 };
  return undefined;
});

const TOMORROW_POLAR_NIGHT_CLEAR = fmiHours("2026-11-24T08:00:00Z", -4, (hour) => {
  if (hour >= 14 && hour < 38) {
    return {
      SmartSymbol: CLEAR_NIGHT,
      Temperature: hour === 28 ? -2 : hour === 20 ? -8 : -5,
    };
  }
  return undefined;
});

const TOMORROW_MORNING_SKY_CHANGE = fmiHours("2026-11-24T08:00:00Z", 2, (hour) => {
  if (hour >= 20 && hour < 38) {
    return {
      SmartSymbol: CLEAR_DAY,
      Temperature: hour === 28 ? 6 : hour === 20 ? -1 : 3,
    };
  }
  return undefined;
});

const CLOUDY_WITH_A_SUNNY_SPELL = fmiHours("2026-11-24T06:00:00Z", 4, (hour) => {
  if (hour >= 3 && hour < 7) return { SmartSymbol: CLEAR_DAY };
  return hour >= 13 ? { SmartSymbol: CLEAR_NIGHT } : undefined;
});

const CLOUDS_IN_THE_NIGHT = fmiHours("2026-11-24T17:00:00Z", 4, (hour) =>
  hour >= 7 && hour < 10 ? undefined : { SmartSymbol: CLEAR_NIGHT },
);

const CHANGING_THROUGH_THE_EVENING = fmiHours("2026-11-24T06:00:00Z", 4, (hour) => {
  if (hour >= 3 && hour < 8) return { SmartSymbol: CLEAR_DAY };
  return hour >= 13 && hour < 16 ? { SmartSymbol: CLEAR_NIGHT } : undefined;
});

const CLEAR_NIGHT_THEN_CLOUDY = fmiHours("2026-11-24T06:00:00Z", 4, (hour) => {
  if (hour >= 3 && hour < 7) return { SmartSymbol: CLEAR_DAY };
  return hour >= 13 && hour < 21 ? { SmartSymbol: CLEAR_NIGHT } : undefined;
});

const CHANGING_TODAY_AND_TOMORROW = fmiHours("2026-11-24T06:00:00Z", 4, (hour) => {
  if ((hour >= 4 && hour < 7) || (hour >= 26 && hour < 30)) return { SmartSymbol: CLEAR_DAY };
  if (hour >= 7 && hour < 10) return { SmartSymbol: FOG };
  return hour >= 35 ? { SmartSymbol: CLEAR_NIGHT } : undefined;
});

const RAIN_ONLY_ON_25TH_HOUR = fmiHours("2026-11-24T10:00:00Z", 4, (hour) =>
  hour === 24 ? { SmartSymbol: RAIN, Precipitation1h: 2.0, PoP: 90 } : undefined,
);

function truncateFmiAfter(base: Fixture, lastIsoTime: string): Fixture {
  const cutoff = Math.floor(Date.parse(lastIsoTime) / 1000);
  const lines = base.body.split("\n");
  const positionsStart = lines.findIndex((line) => line.includes("<gmlcov:positions>"));
  const tuplesStart = lines.findIndex((line) => line.includes("<gml:doubleOrNilReasonTupleList>"));
  const tuplesEnd = lines.findIndex((line) => line.includes("</gml:doubleOrNilReasonTupleList>"));
  for (let row = 0; row < tuplesEnd - tuplesStart - 1; row += 1) {
    const epoch = Number(lines[positionsStart + 1 + row]!.trim().split(/\s+/)[2]);
    if (epoch > cutoff) {
      const cells = lines[tuplesStart + 1 + row]!.trim().split(/\s+/).map(() => "NaN");
      lines[tuplesStart + 1 + row] = `                ${cells.join(" ")} `;
    }
  }
  return { meta: base.meta, body: lines.join("\n") };
}

function shiftFmiFixture(base: Fixture, targetStartIso: string): Fixture {
  const lines = base.body.split("\n");
  const positionsStart = lines.findIndex((line) => line.includes("<gmlcov:positions>"));
  const positionsEnd = lines.findIndex((line) => line.includes("</gmlcov:positions>"));
  const originalFirstEpoch = Number(lines[positionsStart + 1]!.trim().split(/\s+/)[2]);
  const delta = Math.floor(Date.parse(targetStartIso) / 1000) - originalFirstEpoch;
  for (let i = positionsStart + 1; i < positionsEnd; i += 1) {
    const parts = lines[i]!.trim().split(/\s+/);
    parts[2] = String(Number(parts[2]) + delta);
    lines[i] = `                ${parts[0]} ${parts[1]}  ${parts[2]}`;
  }
  return { meta: base.meta, body: lines.join("\n") };
}

function hourlyRegion(label = /^Next 24 hours hourly forecast|^Tomorrow hourly forecast/) {
  return screen.getByRole("region", { name: label });
}

async function openPlace(place: Place, options: RenderAppOptions = {}, currentConditions = "Current conditions") {
  const app = await renderApp({
    timeZone: place.timeZone,
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places: [place], lastViewedPlaceId: place.id } },
  });
  const current = await screen.findByLabelText(currentConditions);
  return { app, current };
}

function summaryText(windowId: "next-24-hours" | "tomorrow" = "next-24-hours"): string | null {
  const slide = document.querySelector<HTMLElement>(`.summary-slide[data-summary-window="${windowId}"]`);
  return slide?.querySelector(".summary")?.textContent ?? null;
}

describe("forecast summary", () => {
  it("says when snow falling now stops, in a 24-hour locale's clock style, with tonight's low", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-24T18:20:00Z",
      language: "en-GB",
      responses: { fmi: SNOW_THIS_EVENING },
    });

    expect(summaryText()).toMatch(/^Snow until around 23:00, then cloudy\. Low [\u2212-]8\u00b0\.$/);
  });

  it("leads with the sky before rain that starts later and says when the rain starts and stops, with today's high", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-24T05:00:00Z",
      responses: { fmi: RAIN_FROM_NOON },
    });

    expect(summaryText()).toBe("Cloudy this morning, rain from around 12 PM into the evening. High 7\u00b0.");
  });

  it("calls the night under way overnight and the next night late tonight", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-25T01:30:00Z",
      responses: { fmi: RAIN_TODAY_AND_LATE_TONIGHT },
    });

    expect(summaryText()).toBe(
      "Cloudy overnight, rain from around 7 AM into the evening. Chance of rain late tonight. High 7\u00b0.",
    );
  });

  it("gives a windy day's top gust in the user's wind speed unit", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      language: "en-US",
      responses: { fmi: WINDY_AFTERNOON },
    });

    expect(summaryText()).toBe("Cloudy for the next 24 hours. Windy, gusts up to 43 mph. High 39\u00b0.");
  });

  it("words on-and-off thundershowers after a leading sky as a chance of them", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-24T13:00:00Z",
      responses: { fmi: THUNDERSHOWERS_ON_AND_OFF },
    });

    expect(summaryText()).toBe(
      "Cloudy this afternoon, with a chance of thundershowers on and off from around 6 PM through the night. High 8\u00b0.",
    );
  });

  it("still gives a later fog spell, as again, after a foggy sky", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-24T05:00:00Z",
      responses: { fmi: FOG_THIS_MORNING_AND_EVENING },
    });

    expect(summaryText()).toBe("Foggy this morning, cloudy from around 12 PM. Fog again this evening. High 4\u00b0.");
  });

  it("gives an imperial place's temperature in \u00b0F", async () => {
    await openPlace(SPRINGFIELD, { language: "en-US" });

    expect(summaryText()).toBe("Clear for the next 24 hours. Low 48\u00b0.");
  });

  it("hides the forecast summary card and switcher in the Finnish UI language and keeps 48 hours", async () => {
    const { app } = await openPlace(
      HELSINKI,
      { now: "2026-11-24T18:20:00Z", language: "fi-FI", responses: { fmi: SNOW_THIS_EVENING } },
      "S\u00e4\u00e4 nyt",
    );

    expect(document.querySelector(".summary-section")).toBeNull();
    expect(document.querySelector(".summary")).toBeNull();
    const strip = screen.getByRole("region", { name: "Seuraavat 48 tuntia" });
    expect(within(strip).getAllByRole("listitem")).toHaveLength(48);

    act(() => app.resizeTo(1024));
    const chartRegion = await screen.findByRole("region", { name: "Seuraavat 48 tuntia" });
    expect(chartRegion.querySelectorAll("[data-hour-index]")).toHaveLength(48);
  });

  it("shows no forecast summary for a cached forecast offline once fewer than 6 hours of it are left and keeps the hourly heading", async () => {
    const { app } = await openPlace(HELSINKI, { now: "2026-11-24T08:00:00Z" });
    expect(summaryText()).not.toBeNull();

    app.setOffline(true);
    app.clock.advance(207 * HOUR_MS);
    await app.remount();

    await screen.findByLabelText("Current conditions");
    expect(document.querySelector(".summary-section")).toBeNull();
    const hourly = hourlyRegion(/^Next 24 hours hourly forecast$/);
    expect(within(hourly).getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
  });

  it("keeps the Next 24 hours summary aligned with the 24 shown hours at a non-hour-aligned time", async () => {
    await openPlace(HELSINKI, {
      now: "2026-11-24T10:30:00Z",
      responses: { fmi: RAIN_ONLY_ON_25TH_HOUR },
    });

    expect(summaryText()).toBe("Cloudy for the next 24 hours. High 4\u00b0.");
    const items = within(hourlyRegion(/^Next 24 hours hourly forecast$/)).getAllByRole("listitem");
    expect(items).toHaveLength(24);
    expect(items[23]!.querySelector("time")?.dateTime).toBe("2026-11-25T09:00:00.000Z");
  });

  it("says clear all day for Tomorrow during polar night", async () => {
    const { app } = await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_POLAR_NIGHT_CLEAR },
    });

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(summaryText("tomorrow")).toBe("Clear all day. High -2\u00b0, low -8\u00b0.");
  });

  it("words a Tomorrow overnight-to-morning sky change with day parts only", async () => {
    const { app } = await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_SKY_CHANGE },
    });

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(summaryText("tomorrow")).toBe("Cloudy overnight, sunny from the morning. High 6\u00b0, low -1\u00b0.");
  });

  it.each([
    [
      "2026-11-24T06:00:00Z",
      CLOUDY_WITH_A_SUNNY_SPELL,
      "Cloudy this morning, sunny from around 11 AM, cloudy again this afternoon, then clear from this evening. High 4\u00b0.",
    ],
    [
      "2026-11-24T17:30:00Z",
      CLOUDS_IN_THE_NIGHT,
      "Clear this evening, cloudy overnight, then clear again. Low 4\u00b0.",
    ],
    [
      "2026-11-24T06:00:00Z",
      CHANGING_THROUGH_THE_EVENING,
      "Cloudy this morning, sunny from around 11 AM, cloudy again this evening, then clear, changing again later. High 4\u00b0.",
    ],
    [
      "2026-11-24T06:00:00Z",
      CLEAR_NIGHT_THEN_CLOUDY,
      "Cloudy this morning, sunny from around 11 AM, cloudy again this afternoon, clear from this evening, changing again later. High 4\u00b0.",
    ],
  ])("words the skies from %s with again for a returning one, and then for the last unless it has its own time and more follow", async (now, fmi, expected) => {
    await openPlace(HELSINKI, { now, responses: { fmi } });

    expect(summaryText()).toBe(expected);
  });

  it("says then for a sky in between that shares the day part before it, and ends Tomorrow's four skies in the evening", async () => {
    await openPlace(HELSINKI, { now: "2026-11-24T06:00:00Z", responses: { fmi: CHANGING_TODAY_AND_TOMORROW } });

    expect(summaryText()).toBe(
      "Cloudy this morning, sunny from around 12 PM, then foggy, then cloudy again from this evening. High 4\u00b0.",
    );
    expect(summaryText("tomorrow")).toBe(
      "Cloudy overnight, sunny in the morning, cloudy again in the afternoon, then clear in the evening. High 4\u00b0, low 4\u00b0.",
    );
  });
});

describe("Next 24 hours / Tomorrow forecast summary card", () => {
  it("switches between Next 24 hours and Tomorrow via button click, showing day parts and high/low", async () => {
    const { app } = await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_RAIN },
    });

    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));

    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();
    expect(summaryText("tomorrow")).toBe("Cloudy overnight, rain in the morning. High 7\u00b0, low -1\u00b0.");

    await app.user.click(screen.getByRole("button", { name: "\u2190 Next 24 hours" }));
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
  });

  it("switches windows when IntersectionObserver reports a horizontal swipe, syncs page dots and moves focus off the inert slide", async () => {
    const { app } = await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_RAIN },
    });

    screen.getByRole("button", { name: "Tomorrow \u2192" }).focus();
    const tomorrowSlide = document.querySelector<HTMLElement>('.summary-slide[data-summary-window="tomorrow"]')!;
    app.scrollIntoView(tomorrowSlide);

    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();
    const dots = screen.getByRole("group", { name: "Forecast window" });
    expect(within(dots).getByRole("button", { name: "Tomorrow" }).getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "\u2190 Next 24 hours" }));
  });

  it("reconciles programmatic scrolling interrupted by a user gesture and handles active-dot clicks", async () => {
    const { app } = await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_RAIN },
    });

    const track = document.querySelector<HTMLElement>(".summary-track")!;
    Object.defineProperty(track, "clientWidth", { configurable: true, value: 360 });

    const next24Slide = document.querySelector<HTMLElement>('.summary-slide[data-summary-window="next-24-hours"]')!;
    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();

    app.scrollIntoView(next24Slide);
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();

    track.scrollLeft = 0;
    act(() => {
      track.dispatchEvent(new Event("pointerdown"));
    });
    await act(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
    expect(hourlyRegion(/^Next 24 hours hourly forecast$/)).toBeTruthy();

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();
    track.scrollLeft = 0;
    const dots = screen.getByRole("group", { name: "Forecast window" });
    await app.user.click(within(dots).getByRole("button", { name: "Tomorrow" }));
    expect(track.style.scrollSnapType).toBe("none");

    const tomorrowSlide = document.querySelector<HTMLElement>('.summary-slide[data-summary-window="tomorrow"]')!;
    track.scrollLeft = 40;
    act(() => {
      track.dispatchEvent(new Event("scrollend"));
    });
    app.scrollIntoView(tomorrowSlide);
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();
    expect(track.style.scrollSnapType).toBe("none");

    await vi.waitFor(() => {
      expect(track.scrollLeft).toBe(360);
      expect(track.style.scrollSnapType).toBe("");
    });
    await app.user.click(within(dots).getByRole("button", { name: "Tomorrow" }));
    expect(track.style.scrollSnapType).toBe("");
  });

  it("switches windows with Left and Right arrow keys without navigating to another place", async () => {
    const app = await renderApp({
      timeZone: HELSINKI.timeZone,
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_RAIN },
      stored: { [PLACES_KEY]: { version: 1, places: [HELSINKI, SPRINGFIELD], lastViewedPlaceId: HELSINKI.id } },
    });
    await screen.findAllByLabelText("Current conditions");

    const toTomorrow = screen.getByRole("button", { name: "Tomorrow \u2192" });
    toTomorrow.focus();
    await app.user.keyboard("{ArrowRight}");

    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "\u2190 Next 24 hours" }));
    expect(screen.getByRole("navigation", { name: "Places" }).querySelector('[aria-current="true"]')?.getAttribute("aria-label")).toBe("Helsinki");

    await app.user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tomorrow \u2192" }));
  });

  it("resets back to Next 24 hours when switching places on phone and larger screens", async () => {
    const app = await renderApp({
      timeZone: HELSINKI.timeZone,
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_RAIN },
      stored: { [PLACES_KEY]: { version: 1, places: [HELSINKI, SPRINGFIELD], lastViewedPlaceId: HELSINKI.id } },
    });
    await screen.findAllByLabelText("Current conditions");

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();

    act(() => app.swipeTo(SPRINGFIELD.id));
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();

    act(() => app.swipeTo(HELSINKI.id));
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    const places = screen.getByRole("navigation", { name: "Places" });
    await app.user.click(within(places).getByRole("button", { name: "Springfield" }));
    await app.user.click(within(places).getByRole("button", { name: "Helsinki" }));
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();

    act(() => app.resizeTo(1200));
    await app.user.click(await screen.findByRole("button", { name: "Tomorrow \u2192" }));
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();

    await app.user.click(screen.getByRole("tab", { name: /Springfield/ }));
    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
  });

  it("places active warnings under current conditions and above the forecast summary card", async () => {
    const oulu: Place = { ...HELSINKI, id: "place-oulu", name: "Oulu", coordinates: { lat: 65.0121, lon: 25.4651 } };
    const { current } = await openPlace(oulu, { now: "2026-11-24T08:00:00Z" });
    const warnings = await screen.findByRole("region", { name: "Warnings" });
    const summary = screen.getByRole("region", { name: "Forecast window" });

    expect(current.compareDocumentPosition(warnings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warnings.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("omits the Tomorrow slide, switch button and dots when Tomorrow has 0 one-hour intervals", async () => {
    const noTomorrow = truncateFmiAfter(FIXTURES.fmi, "2026-11-24T21:00:00Z");
    await openPlace(HELSINKI, {
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: noTomorrow },
    });

    expect(screen.getByRole("heading", { level: 2, name: "Next 24 hours" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tomorrow \u2192" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Forecast window" })).toBeNull();
    const hourly = hourlyRegion(/^Next 24 hours hourly forecast$/);
    expect(within(hourly).queryByRole("heading")).toBeNull();
    expect(within(hourly).getAllByRole("listitem")).toHaveLength(14);
  });

  it("allows switching to Tomorrow while hiding its summary text when it has 1 to 5 one-hour intervals", async () => {
    const shortTomorrow = truncateFmiAfter(FIXTURES.fmi, "2026-11-25T00:00:00Z");
    const { app } = await openPlace(HELSINKI, {
      language: "en-FI",
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: shortTomorrow },
    });

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(screen.getByRole("heading", { level: 2, name: "Tomorrow \u00b7 Wed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "\u2190 Next 24 hours" })).toBeTruthy();
    expect(summaryText("tomorrow")).toBeNull();
    const hourly = hourlyRegion(/^Tomorrow hourly forecast$/);
    const items = within(hourly).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText("00")).toBeTruthy();
    expect(within(hourly).queryByText("Now")).toBeNull();
  });

  it("pairs the phone hourly strip with the active window and resets horizontal scroll on switch", async () => {
    const { app } = await openPlace(HELSINKI, {
      language: "en-FI",
      now: "2026-11-24T08:00:00Z",
      responses: { fmi: TOMORROW_MORNING_RAIN },
    });

    const next24 = hourlyRegion(/^Next 24 hours hourly forecast$/);
    expect(within(next24).queryByRole("heading")).toBeNull();
    expect(next24.querySelector(".card-heading")).toBeNull();
    expect(next24.querySelector(".card-footer")?.textContent).toBe("Precipitation \u00b7 mm");
    const next24Items = within(next24).getAllByRole("listitem");
    expect(next24Items).toHaveLength(24);
    expect(within(next24Items[0]!).getByText("Now")).toBeTruthy();

    const list = within(next24).getByRole("list");
    list.scrollLeft = 240;

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));

    const tomorrow = hourlyRegion(/^Tomorrow hourly forecast$/);
    expect(within(tomorrow).queryByRole("heading")).toBeNull();
    expect(tomorrow.querySelector(".card-heading")).toBeNull();
    expect(tomorrow.querySelector(".card-footer")?.textContent).toBe("Precipitation \u00b7 mm");
    expect(within(tomorrow).getByRole("list").scrollLeft).toBe(0);
    const tomorrowItems = within(tomorrow).getAllByRole("listitem");
    expect(tomorrowItems).toHaveLength(24);
    expect(within(tomorrowItems[0]!).getByText("00")).toBeTruthy();
    expect(within(tomorrowItems[23]!).getByText("23")).toBeTruthy();
    expect(within(tomorrow).queryByText("Now")).toBeNull();

    within(tomorrow).getByRole("list").scrollLeft = 180;
    await app.user.click(screen.getByRole("button", { name: "\u2190 Next 24 hours" }));
    expect(within(hourlyRegion(/^Next 24 hours hourly forecast$/)).getByRole("list").scrollLeft).toBe(0);
  });

  it("pairs the larger-screen hourly chart with the active window and keeps the time zone label", async () => {
    const { app } = await openPlace(SPRINGFIELD, {
      viewportWidth: 1024,
      language: "en-US",
      timeZone: "Europe/Helsinki",
      now: "2026-11-24T12:00:00Z",
    });

    const next24 = hourlyRegion(/^Next 24 hours hourly forecast/);
    expect(within(next24).queryByRole("heading")).toBeNull();
    expect(next24.querySelector(".card-heading")?.textContent).toContain("Chicago time");
    expect(next24.querySelector(".chart-footer")?.textContent).toContain("Wind mph");
    const next24Chart = within(next24).getByRole("img", { name: /^Next 24 hours forecast chart/ });
    expect(next24Chart.querySelectorAll("[data-hour-index]")).toHaveLength(24);

    await app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));

    const tomorrow = hourlyRegion(/^Tomorrow hourly forecast/);
    expect(within(tomorrow).queryByRole("heading")).toBeNull();
    expect(tomorrow.querySelector(".card-heading")?.textContent).toContain("Chicago time");
    const tomorrowChart = within(tomorrow).getByRole("img", { name: /^Tomorrow forecast chart/ });
    const columns = tomorrowChart.querySelectorAll("[data-hour-index]");
    expect(columns).toHaveLength(24);

    await app.user.click(columns[0]!);
    expect(within(tomorrow).getByRole("status").textContent).toMatch(/^Wed 12:00 AM/);
  });

  it("shows all 23 hours of a spring-forward DST tomorrow and all 25 hours of a fall-back DST tomorrow", async () => {
    const springFixture = shiftFmiFixture(FIXTURES.fmi, "2026-03-27T00:00:00Z");
    const spring = await openPlace(HELSINKI, {
      language: "en-FI",
      now: "2026-03-27T22:00:00Z",
      responses: { fmi: springFixture },
    });
    await spring.app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    expect(within(hourlyRegion(/^Tomorrow hourly forecast$/)).getAllByRole("listitem")).toHaveLength(23);
    act(() => spring.app.resizeTo(1024));
    await spring.app.user.click(await screen.findByRole("button", { name: "Tomorrow \u2192" }));
    expect(hourlyRegion(/^Tomorrow hourly forecast$/).querySelectorAll("[data-hour-index]")).toHaveLength(23);
    spring.app.unmount();

    const fallFixture = shiftFmiFixture(FIXTURES.fmi, "2026-10-23T00:00:00Z");
    const fall = await openPlace(HELSINKI, {
      language: "en-FI",
      now: "2026-10-23T21:00:00Z",
      responses: { fmi: fallFixture },
    });
    await fall.app.user.click(screen.getByRole("button", { name: "Tomorrow \u2192" }));
    const fallItems = within(hourlyRegion(/^Tomorrow hourly forecast$/)).getAllByRole("listitem");
    expect(fallItems).toHaveLength(25);
    expect(within(fallItems[24]!).getByText("23")).toBeTruthy();
    act(() => fall.app.resizeTo(1024));
    await fall.app.user.click(await screen.findByRole("button", { name: "Tomorrow \u2192" }));
    const columns = [...hourlyRegion(/^Tomorrow hourly forecast$/).querySelectorAll("[data-hour-index]")];
    expect(columns).toHaveLength(25);
    const gaps = columns.slice(1).map((column, i) => Number(column.getAttribute("x")) - Number(columns[i]!.getAttribute("x")));
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.01);
  });

  it("drops elapsed hours from the Next 24 hours strip when an offline cached forecast ages", async () => {
    const { app } = await openPlace(HELSINKI, {
      language: "en-FI",
      now: "2026-11-24T08:00:00Z",
    });
    expect(
      within(hourlyRegion(/^Next 24 hours hourly forecast$/)).getAllByRole("listitem")[0]!.querySelector("time")?.dateTime,
    ).toBe("2026-11-24T08:00:00.000Z");

    app.setOffline(true);
    app.clock.advance(6 * HOUR_MS);
    await app.remount();

    await screen.findByLabelText("Current conditions");
    const items = within(hourlyRegion(/^Next 24 hours hourly forecast$/)).getAllByRole("listitem");
    expect(items).toHaveLength(24);
    expect(items[0]!.querySelector("time")?.dateTime).toBe("2026-11-24T14:00:00.000Z");
    expect(within(items[0]!).getByText("Now")).toBeTruthy();
  });

  it("keeps a full rolling 24 hours from cached intervals when an offline forecast is older than 24 hours", async () => {
    const { app } = await openPlace(HELSINKI, {
      language: "en-FI",
      now: "2026-11-24T08:00:00Z",
    });

    app.setOffline(true);
    app.clock.advance(30 * HOUR_MS);
    await app.remount();

    await screen.findByLabelText("Current conditions");
    const items = within(hourlyRegion(/^Next 24 hours hourly forecast$/)).getAllByRole("listitem");
    expect(items).toHaveLength(24);
    expect(items[0]!.querySelector("time")?.dateTime).toBe("2026-11-25T14:00:00.000Z");
    expect(items[23]!.querySelector("time")?.dateTime).toBe("2026-11-26T13:00:00.000Z");
    expect(summaryText()).toBe("Clear this evening, partly cloudy from around 21.00, cloudy overnight, then sunny from tomorrow morning. High -1\u00b0.");
  });
});
