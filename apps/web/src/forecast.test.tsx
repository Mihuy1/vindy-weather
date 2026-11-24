import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CONDITION_ICONS } from "./conditions.ts";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour } from "./test/fixtures.ts";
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

  it("renders no precipitation line in the hourly strip on a dry forecast", async () => {
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: dryFmiFixture() },
    });
    expect(hourly.querySelectorAll(".hour-precip")).toHaveLength(0);
  });

  it("reserves the precipitation line across all hours when any hour is wet", async () => {
    const wetFixture = withFmiHour(dryFmiFixture(), "2026-11-24T10:00:00Z", { Precipitation1h: 0.6, PoP: 70 });
    const { hourly } = await openPlace(HELSINKI, {
      language: "en-FI",
      timeZone: "Europe/Helsinki",
      responses: { fmi: wetFixture },
    });
    const precipCells = hourly.querySelectorAll(".hour-precip");
    expect(precipCells).toHaveLength(48);
    expect(precipCells[0]!.textContent).toBe("");
    expect(precipCells[2]!.textContent).toBe("0,6");
    expect(precipCells[2]!.getAttribute("aria-label")).toMatch(/^0,6 mm, 70\s?%$/);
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
});
