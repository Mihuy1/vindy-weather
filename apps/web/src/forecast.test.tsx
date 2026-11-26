import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CONDITION_ICONS } from "./conditions.ts";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour, withNwsHourChance } from "./test/fixtures.ts";
import { renderApp, type RenderAppOptions } from "./test/harness.tsx";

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

const NEW_YORK: Place = {
  id: "place-new-york",
  name: "New York",
  region: "New York",
  country: "US",
  countryName: "United States",
  coordinates: { lat: 40.7128, lon: -74.006 },
  timeZone: "America/New_York",
  source: "nws",
  openMeteoId: "5128581",
};

const TROMSO: Place = {
  id: "place-tromso",
  name: "Troms\u00f8",
  region: "Troms",
  country: "NO",
  countryName: "Norway",
  coordinates: { lat: 69.6492, lon: 18.9553 },
  timeZone: "Europe/Oslo",
  source: "metno",
  openMeteoId: "3133880",
};

async function openPlace(place: Place, options: RenderAppOptions = {}) {
  const app = await renderApp({
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places: [place], lastViewedPlaceId: place.id } },
  });
  const hourly = await screen.findByRole("region", { name: /^Next 48 hours/ });
  const daily = await screen.findByRole("region", { name: /^\d+ days?$/ });
  return { app, hourly, daily };
}

function dryFmiFixture() {
  const startMs = Date.parse("2026-11-24T08:00:00Z");
  let fixture = FIXTURES.fmi;
  for (let hour = 0; hour < 48; hour += 1) {
    const iso = new Date(startMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
    fixture = withFmiHour(fixture, iso, { Precipitation1h: 0, PoP: 0 });
  }
  return fixture;
}

describe("hourly strip", () => {
  it("shows 48 hours with time, daylight icon, temperature, wind and day dividers at local midnight", async () => {
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiFixture() },
    });

    expect(within(hourly).getByRole("heading", { level: 2 }).textContent).toBe("Next 48 hours");

    const items = within(hourly).getAllByRole("listitem");
    expect(items).toHaveLength(48);

    expect(within(items[0]!).getByText("Now")).toBeTruthy();
    expect(within(items[0]!).getByRole("img", { name: "Overcast" }).getAttribute("src")).toBe(
      CONDITION_ICONS.overcast.day,
    );
    expect(within(items[0]!).getByText("1°")).toBeTruthy();
    expect(within(items[0]!).getByRole("img", { name: "from north" })).toBeTruthy();
    expect(within(items[0]!).getByText("7 m/s")).toBeTruthy();

    expect(within(items[1]!).getByText("11")).toBeTruthy();
    expect(within(items[6]!).getByRole("img", { name: "Partly cloudy" }).getAttribute("src")).toBe(
      CONDITION_ICONS["partly-cloudy"].night,
    );

    const dividers = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.dataset.dayDivider === "true");
    expect(dividers.map(({ index }) => index)).toEqual([14, 38]);
    expect(within(dividers[0]!.item).getByText("Wed")).toBeTruthy();
    expect(within(dividers[0]!.item).getByText("00")).toBeTruthy();
    expect(within(dividers[1]!.item).getByText("Thu")).toBeTruthy();
    expect(within(dividers[1]!.item).getByText("00")).toBeTruthy();
  });

  it("shows the place's time zone in the heading only when it differs from the device's", async () => {
    const different = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "Europe/Helsinki",
    });
    expect(within(different.hourly).getByRole("heading", { level: 2 }).textContent).toBe(
      "Next 48 hours · New York time",
    );
    const items = within(different.hourly).getAllByRole("listitem");
    const dividers = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.dataset.dayDivider === "true");
    expect(dividers.map(({ index }) => index)).toEqual([21, 45]);
    expect(within(dividers[0]!.item).getByText("Wed")).toBeTruthy();
    expect(within(dividers[0]!.item).getByText("12 AM")).toBeTruthy();
    different.app.unmount();

    const same = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "America/New_York",
    });
    expect(within(same.hourly).getByRole("heading", { level: 2 }).textContent).toBe("Next 48 hours");
  });

  it("renders no precipitation lines or heading label in the hourly strip on a dry forecast", async () => {
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiFixture() },
    });
    expect(hourly.querySelectorAll(".hour-chance")).toHaveLength(0);
    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(0);
    expect(hourly.querySelectorAll(".hour-precip-label")).toHaveLength(0);
    expect(precipitationHeading(hourly)).toBeNull();
  });
});

function precipitationHeading(hourly: HTMLElement): string | null {
  return hourly.querySelector(".card-heading-aside")?.textContent ?? null;
}

function hourParts(item: HTMLElement) {
  return {
    chance: item.querySelector(".hour-chance"),
    amount: item.querySelector(".hour-precip"),
    label: item.querySelector(".hour-precip-label")?.textContent ?? null,
  };
}

describe("hourly precipitation", () => {
  it("shows an FMI hour's precipitation chance above its amount, with the unit in the heading", async () => {
    let fixture = dryFmiFixture();
    fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    fixture = withFmiHour(fixture, "2026-11-24T11:00:00Z", { Precipitation1h: 0.3, PoP: 30 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    expect(precipitationHeading(hourly)).toBe("Precipitation · mm");
    expect(within(hourly).getByRole("heading", { level: 2 }).textContent).toBe("Next 48 hours");

    const items = within(hourly).getAllByRole("listitem");
    const wet = hourParts(items[2]!);
    expect(wet.chance!.textContent).toMatch(/^70\s?%$/);
    expect(wet.amount!.textContent).toBe("0,6");
    expect(wet.chance!.compareDocumentPosition(wet.amount!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(wet.label).toMatch(/^70\s?% chance, 0,6 millimetres$/);

    const damp = hourParts(items[3]!);
    expect(damp.chance!.textContent).toMatch(/^30\s?%$/);
    expect(damp.amount!.textContent).toBe("0,3");
    expect(damp.label).toMatch(/^30\s?% chance, 0,3 millimetres$/);
  });

  it("marks a precipitation chance of 50% or more as high and a lower one as muted", async () => {
    let fixture = dryFmiFixture();
    fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 50 });
    fixture = withFmiHour(fixture, "2026-11-24T11:00:00Z", { Precipitation1h: 0.3, PoP: 49 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    const items = within(hourly).getAllByRole("listitem");
    expect(hourParts(items[2]!).chance!.classList.contains("high")).toBe(true);
    expect(hourParts(items[3]!).chance!.classList.contains("high")).toBe(false);
  });

  it("reserves the precipitation chance and amount lines in every hour when any hour shows them", async () => {
    const fixture = withFmiHour(dryFmiFixture(), "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    expect(hourly.querySelectorAll(".hour-chance")).toHaveLength(48);
    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(48);
    expect(hourly.querySelectorAll(".hour-precip-label")).toHaveLength(1);
    const dry = hourParts(within(hourly).getAllByRole("listitem")[0]!);
    expect(dry.chance!.textContent).toBe("");
    expect(dry.chance!.getAttribute("aria-hidden")).toBe("true");
    expect(dry.amount!.textContent).toBe("");
    expect(dry.amount!.getAttribute("aria-hidden")).toBe("true");
    expect(dry.label).toBeNull();
  });

  it("shows nothing for an hour with an amount but a precipitation chance under 10%", async () => {
    let fixture = dryFmiFixture();
    fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    fixture = withFmiHour(fixture, "2026-11-24T11:00:00Z", { Precipitation1h: 0.8, PoP: 9 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    const unlikely = hourParts(within(hourly).getAllByRole("listitem")[3]!);
    expect(unlikely.chance!.textContent).toBe("");
    expect(unlikely.amount!.textContent).toBe("");
    expect(unlikely.label).toBeNull();
  });

  it("shows the amount alone for an hour whose source gives no precipitation chance", async () => {
    let fixture = dryFmiFixture();
    fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    fixture = withFmiHour(fixture, "2026-11-24T11:00:00Z", { Precipitation1h: 0.4, PoP: NaN });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    const noChance = hourParts(within(hourly).getAllByRole("listitem")[3]!);
    expect(noChance.chance!.textContent).toBe("");
    expect(noChance.amount!.textContent).toBe("0,4");
    expect(noChance.label).toBe("0,4 millimetres");
  });

  it("reserves only the amount line when no hour shows a precipitation chance", async () => {
    const startMs = Date.parse("2026-11-24T08:00:00Z");
    let fixture = FIXTURES.fmi;
    for (let hour = 0; hour < 48; hour += 1) {
      const iso = new Date(startMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
      fixture = withFmiHour(fixture, iso, { Precipitation1h: hour === 2 ? 0.4 : 0, PoP: NaN });
    }
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    expect(hourly.querySelectorAll(".hour-chance")).toHaveLength(0);
    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(48);
    expect(precipitationHeading(hourly)).toBe("Precipitation · mm");
  });

  it("names inches in the heading for the imperial unit system", async () => {
    const fixture = withFmiHour(dryFmiFixture(), "2026-11-24T10:00:00Z", { Precipitation1h: 2.54, PoP: 80 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-US",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    expect(precipitationHeading(hourly)).toBe("Precipitation · in");
    const wet = hourParts(within(hourly).getAllByRole("listitem")[2]!);
    expect(wet.amount!.textContent).toBe("0.10");
    expect(wet.label).toBe("80% chance, 0.10 inches");
  });

  it("shows a MET Norway place's precipitation range under its chance, read out as a range", async () => {
    const { hourly } = await openPlace(TROMSO, {
      language: "en-GB",
      timeZone: "Europe/Oslo",
      responses: { metno: FIXTURES.metnoTromso },
    });

    expect(precipitationHeading(hourly)).toBe("Precipitation · mm");
    const items = within(hourly).getAllByRole("listitem");

    const unlikely = hourParts(items[3]!);
    expect(unlikely.amount!.textContent).toBe("");
    expect(unlikely.label).toBeNull();

    const startsAtZero = hourParts(items[4]!);
    expect(startsAtZero.chance!.textContent).toBe("15%");
    expect(startsAtZero.amount!.textContent).toBe("0\u20130.2");
    expect(startsAtZero.label).toBe("15% chance, 0 to 0.2 millimetres");

    const wet = hourParts(items[7]!);
    expect(wet.chance!.textContent).toBe("61%");
    expect(wet.chance!.classList.contains("high")).toBe(true);
    expect(wet.amount!.textContent).toBe("0.1\u20130.9");
    expect(wet.label).toBe("61% chance, 0.1 to 0.9 millimetres");
    expect(wet.chance!.compareDocumentPosition(wet.amount!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows an FMI place's single amount, not a range", async () => {
    const fixture = withFmiHour(dryFmiFixture(), "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-GB",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    const wet = hourParts(within(hourly).getAllByRole("listitem")[2]!);
    expect(wet.amount!.textContent).toBe("0.6");
    expect(wet.label).toBe("70% chance, 0.6 millimetres");
    expect(hourly.textContent).not.toContain("\u2013");
  });

  it("shows only the precipitation chance for an NWS place, under a plain Precipitation heading", async () => {
    let fixture = FIXTURES.nwsHourly;
    fixture = withNwsHourChance(fixture, "2026-11-24T10:00:00Z", 30);
    fixture = withNwsHourChance(fixture, "2026-11-24T11:00:00Z", 60);
    fixture = withNwsHourChance(fixture, "2026-11-24T12:00:00Z", 9);
    const { hourly } = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "America/New_York",
      responses: { nws: fixture },
    });

    expect(precipitationHeading(hourly)).toBe("Precipitation");
    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(0);
    expect(hourly.querySelectorAll(".hour-chance")).toHaveLength(48);

    const items = within(hourly).getAllByRole("listitem");
    const likely = hourParts(items[3]!);
    expect(likely.chance!.textContent).toBe("60%");
    expect(likely.chance!.classList.contains("high")).toBe(true);
    expect(likely.label).toBe("60% chance");
    const possible = hourParts(items[2]!);
    expect(possible.chance!.textContent).toBe("30%");
    expect(possible.chance!.classList.contains("high")).toBe(false);
    expect(possible.label).toBe("30% chance");
    const unlikely = hourParts(items[4]!);
    expect(unlikely.chance!.textContent).toBe("");
    expect(unlikely.label).toBeNull();
  });
});

describe("daily forecast", () => {
  it("shows 7 days for NWS with daily conditions, min/max and temperature range bars", async () => {
    const { daily } = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "America/New_York",
    });

    expect(within(daily).getByRole("heading", { level: 2 }).textContent).toBe("7 days");

    const rows = within(daily).getAllByRole("listitem");
    expect(rows).toHaveLength(7);
    expect(within(rows[0]!).getByText("Today")).toBeTruthy();
    expect(within(rows[0]!).getByRole("img")).toBeTruthy();
    expect(within(rows[0]!).getByLabelText(/^Low /)).toBeTruthy();
    expect(within(rows[0]!).getByLabelText(/^High /)).toBeTruthy();
    expect(daily.querySelectorAll(".daily-bar-fill")).toHaveLength(7);
    expect(daily.querySelectorAll(".daily-precip")).toHaveLength(0);
  });

  it("keeps an hour hidden from the hourly strip in the daily total", async () => {
    const fixture = withFmiHour(dryFmiFixture(), "2026-11-24T10:00:00Z", { Precipitation1h: 1.4, PoP: 5 });
    const { hourly, daily } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(0);
    expect(within(within(daily).getAllByRole("listitem")[0]!).getByText("1,4 mm")).toBeTruthy();
  });

  it("shows daily precipitation totals and formatted dates for an FMI forecast", async () => {
    const wetFixture = withFmiHour(FIXTURES.fmi, "2026-11-24T10:00:00Z", { Precipitation1h: 1.4, PoP: 80 });
    const { daily } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: wetFixture },
    });

    const rows = within(daily).getAllByRole("listitem");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(within(daily).getByRole("heading", { level: 2 }).textContent).toBe(`${rows.length} days`);
    expect(within(rows[0]!).getByText("Today")).toBeTruthy();
    expect(within(rows[0]!).getByText("1,4 mm")).toBeTruthy();
    expect(within(rows[1]!).getByText("Wed 25")).toBeTruthy();

    const fills = [...daily.querySelectorAll<HTMLElement>(".daily-bar-fill")];
    expect(fills).toHaveLength(rows.length);
    expect(fills.some((fill) => fill.style.left === "0%")).toBe(true);
    expect(fills.some((fill) => fill.style.right === "0%")).toBe(true);
  });

  it("shows a precipitation icon for a cloudy day with 0.5 mm or more of evening showers", async () => {
    const startMs = Date.parse("2026-11-24T22:00:00Z");
    let fixture = FIXTURES.fmi;
    for (let hour = 0; hour < 24; hour += 1) {
      const iso = new Date(startMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
      const evening = hour >= 17 && hour <= 20;
      fixture = withFmiHour(fixture, iso, {
        SmartSymbol: evening ? 21 : 7,
        Precipitation1h: evening ? 0.2 : 0,
        PoP: evening ? 20 : 0,
      });
    }
    const { daily } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    const tomorrow = within(daily).getAllByRole("listitem")[1]!;
    expect(within(tomorrow).getByText("Wed 25")).toBeTruthy();
    expect(within(tomorrow).getByText("0,8 mm")).toBeTruthy();
    expect(within(tomorrow).getByRole("img", { name: "Light rain showers" }).getAttribute("src")).toBe(
      CONDITION_ICONS["light-rain-showers"].day,
    );
  });

  it("steps each daily amount by its amount level", async () => {
    const { daily } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dailyTotalsFixture([0.4, 0.5, 0.9, 1, 4.9, 5, 0, 0.1]) },
    });

    const amounts = dailyAmounts(daily);
    expect(amounts.slice(0, 8)).toEqual([
      { text: "0,4 mm", level: "muted" },
      { text: "0,5 mm", level: "light" },
      { text: "0,9 mm", level: "light" },
      { text: "1,0 mm", level: "moderate" },
      { text: "4,9 mm", level: "moderate" },
      { text: "5,0 mm", level: "heavy" },
      { text: "", level: null },
      { text: "0,1 mm", level: "muted" },
    ]);
  });

  it("decides the amount level from millimetres with imperial units", async () => {
    const { daily } = await openPlace(HELSINKI, {
      language: "en-US",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dailyTotalsFixture([0.4, 0.5, 4.9, 5]) },
    });

    expect(dailyAmounts(daily).slice(0, 4)).toEqual([
      { text: "0.02 in", level: "muted" },
      { text: "0.02 in", level: "light" },
      { text: "0.19 in", level: "moderate" },
      { text: "0.20 in", level: "heavy" },
    ]);
  });
});

function dailyTotalsFixture(totals: readonly number[]) {
  const startMs = Date.parse("2026-11-22T15:00:00Z");
  const endMs = Date.parse("2026-12-03T00:00:00Z");
  let fixture = FIXTURES.fmi;
  for (let ms = startMs; ms <= endMs; ms += 60 * 60 * 1000) {
    const iso = new Date(ms).toISOString().replace(".000Z", "Z");
    fixture = withFmiHour(fixture, iso, { Precipitation1h: 0, PoP: 0 });
  }
  totals.forEach((total, day) => {
    const iso = new Date(Date.parse("2026-11-24T10:00:00Z") + day * 24 * 60 * 60 * 1000)
      .toISOString()
      .replace(".000Z", "Z");
    fixture = withFmiHour(fixture, iso, { Precipitation1h: total, PoP: total > 0 ? 80 : 0 });
  });
  return fixture;
}

function dailyAmounts(daily: HTMLElement) {
  return [...daily.querySelectorAll<HTMLElement>(".daily-precip")].map((amount) => ({
    text: amount.textContent,
    level: amount.getAttribute("data-amount-level"),
  }));
}
