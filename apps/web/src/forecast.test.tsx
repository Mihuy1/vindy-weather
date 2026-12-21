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
  const hourly = await screen.findByRole("region", { name: /^Next 24 hours hourly forecast/ });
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
  it("shows 24 hours with time, daylight icon, temperature, wind and day divider at local midnight", async () => {
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiFixture() },
    });

    expect(within(hourly).queryByRole("heading")).toBeNull();

    const items = within(hourly).getAllByRole("listitem");
    expect(items).toHaveLength(24);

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
    expect(dividers.map(({ index }) => index)).toEqual([14]);
    const dividerTime = dividers[0]!.item.querySelector("time");
    expect(dividerTime?.textContent).toBe("Wed 00");
    expect(dividerTime?.querySelector(".visually-hidden")?.textContent).toBe(" 00");
  });

  it("shows the place's time zone in the heading only when it differs from the device's", async () => {
    const different = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "Europe/Helsinki",
    });
    expect(within(different.hourly).queryByRole("heading")).toBeNull();
    expect(different.hourly.querySelector(".card-heading")?.textContent).toBe("New York time");
    const items = within(different.hourly).getAllByRole("listitem");
    const dividers = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.dataset.dayDivider === "true");
    expect(dividers.map(({ index }) => index)).toEqual([21]);
    const dividerTime = dividers[0]!.item.querySelector("time");
    expect(dividerTime?.textContent).toBe("Wed 12 AM");
    expect(dividerTime?.querySelector(".visually-hidden")?.textContent).toBe(" 12 AM");
    different.app.unmount();

    const same = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "America/New_York",
    });
    expect(same.hourly.querySelector(".card-heading")).toBeNull();
  });

});

function precipitationFooter(hourly: HTMLElement): string | null {
  return hourly.querySelector(".card-footer")?.textContent ?? null;
}

function hourParts(item: HTMLElement) {
  return {
    chance: item.querySelector(".hour-chance"),
    amount: item.querySelector(".hour-precip"),
    label: item.querySelector(".hour-precip-label")?.textContent ?? null,
  };
}

describe("hourly precipitation", () => {
  it("shows an FMI hour's precipitation chance above its amount, with the unit in the footer", async () => {
    let fixture = dryFmiFixture();
    fixture = withFmiHour(fixture, "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    fixture = withFmiHour(fixture, "2026-11-24T11:00:00Z", { Precipitation1h: 0.3, PoP: 30 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: fixture },
    });

    expect(hourly.querySelector(".card-heading")).toBeNull();
    expect(precipitationFooter(hourly)).toBe("Precipitation · mm");
    expect(within(hourly).queryByRole("heading")).toBeNull();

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

  it("shows a MET Norway place's precipitation range under its chance, read out as a range", async () => {
    const { hourly } = await openPlace(TROMSO, {
      language: "en-GB",
      timeZone: "Europe/Oslo",
      responses: { metno: FIXTURES.metnoTromso },
    });

    expect(precipitationFooter(hourly)).toBe("Precipitation · mm");
    const items = within(hourly).getAllByRole("listitem");

    const unlikely = hourParts(items[3]!);
    expect(unlikely.amount!.textContent).toBe("");
    expect(unlikely.label).toBeNull();

    const lowOnDry = hourParts(items[4]!);
    expect(lowOnDry.chance!.textContent).toBe("");
    expect(lowOnDry.amount!.textContent).toBe("");
    expect(lowOnDry.label).toBeNull();

    const startsAtZero = hourParts(items[5]!);
    expect(startsAtZero.chance!.textContent).toBe("30%");
    expect(startsAtZero.amount!.textContent).toBe("0\u20130.4");
    expect(startsAtZero.label).toBe("30% chance, 0 to 0.4 millimetres");

    const wet = hourParts(items[7]!);
    expect(wet.chance!.textContent).toBe("61%");
    expect(wet.chance!.classList.contains("high")).toBe(true);
    expect(wet.amount!.textContent).toBe("0.1\u20130.9");
    expect(wet.label).toBe("61% chance, 0.1 to 0.9 millimetres");
    expect(wet.chance!.compareDocumentPosition(wet.amount!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows only the precipitation chance for an NWS place, with a plain Precipitation footer", async () => {
    let fixture = FIXTURES.nwsHourly;
    fixture = withNwsHourChance(fixture, "2026-11-24T10:00:00Z", 30);
    fixture = withNwsHourChance(fixture, "2026-11-24T11:00:00Z", 60);
    fixture = withNwsHourChance(fixture, "2026-11-24T12:00:00Z", 9);
    const { hourly } = await openPlace(NEW_YORK, {
      language: "en-US",
      timeZone: "America/New_York",
      responses: { nws: fixture },
    });

    expect(precipitationFooter(hourly)).toBe("Precipitation");
    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(0);
    expect(hourly.querySelectorAll(".hour-chance")).toHaveLength(24);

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
    const { app, daily } = await openPlace(HELSINKI, {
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
    expect(within(rows[1]!).getByText("Wed")).toBeTruthy();

    const fills = [...daily.querySelectorAll<HTMLElement>(".daily-bar-fill")];
    expect(fills).toHaveLength(rows.length);
    expect(fills.some((fill) => fill.style.left === "0%")).toBe(true);
    expect(fills.some((fill) => fill.style.right === "0%")).toBe(true);

    app.resizeTo(1024);
    const largerDaily = await screen.findByRole("region", { name: /^\d+ days?$/ });
    expect(await within(within(largerDaily).getAllByRole("listitem")[1]!).findByText("Wed 25")).toBeTruthy();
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
