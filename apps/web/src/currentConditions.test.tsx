import { screen, within } from "@testing-library/react";
import { CONDITIONS } from "@vindy/core";
import { describe, expect, it } from "vitest";
import { CONDITION_ICONS, conditionIconTransform } from "./conditions.ts";
import en from "./i18n/en.json";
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
  const current = await screen.findByRole("region", { name: "Current conditions" });
  return { app, current };
}

function tileNames(current: HTMLElement): string[] {
  const details = within(current).queryByRole("list", { name: "Details" });
  if (!details) return [];
  return within(details)
    .getAllByRole("listitem")
    .map((tile) => tile.getAttribute("aria-labelledby"))
    .map((id) => document.getElementById(id!)!.textContent!);
}

function tile(current: HTMLElement, name: string): HTMLElement {
  return within(within(current).getByRole("list", { name: "Details" })).getByRole("listitem", { name });
}

function tileParts(tileElement: HTMLElement) {
  return {
    value: tileElement.querySelector(".v")?.textContent ?? null,
    detail: tileElement.querySelector(".s")?.textContent ?? null,
  };
}

const WET_FMI = withFmiHour(FIXTURES.fmi, "2026-11-24T08:00:00Z", { Precipitation1h: 0.6, PoP: 70 });

describe("current conditions", () => {
  it("shows the temperature, condition, feels-like, today's high and low and every tile for an FMI forecast", async () => {
    const { current } = await openPlace(HELSINKI, { responses: { fmi: WET_FMI } });

    expect(within(current).getByLabelText("Current temperature").textContent).toBe("1°C");
    expect(within(current).getByRole("img", { name: "Overcast" })).toBeTruthy();
    expect(within(current).getByText(/^Feels like [−-]5°$/)).toBeTruthy();
    expect(within(current).getByText("High 1°, Low 0°")).toBeTruthy();
    expect(tileNames(current)).toEqual(["Wind", "Precipitation", "Humidity", "Pressure", "Cloud cover"]);

    const wind = tile(current, "Wind");
    expect(within(wind).getByRole("img", { name: "from north" })).toBeTruthy();
    expect(within(wind).getByText("24 km/h")).toBeTruthy();
    expect(within(wind).getByText("Gusts 45 km/h")).toBeTruthy();
    expect(within(tile(current, "Precipitation")).getByText("0.6 mm")).toBeTruthy();
    expect(within(tile(current, "Precipitation")).getByText("70% chance")).toBeTruthy();
    expect(within(tile(current, "Humidity")).getByText("83%")).toBeTruthy();
    expect(within(tile(current, "Pressure")).getByText("1,017 hPa")).toBeTruthy();
    expect(within(tile(current, "Cloud cover")).getByText("100%")).toBeTruthy();
  });

  it("renders no gust, pressure, cloud cover or feels-like for an NWS forecast and leaves no placeholder", async () => {
    const { current } = await openPlace(SPRINGFIELD, { language: "en-US" });

    expect(tileNames(current)).toEqual(["Wind", "Humidity"]);
    expect(within(current).queryByText(/Gusts/)).toBeNull();
    expect(within(current).queryByText(/Feels like/)).toBeNull();
    expect(within(current).queryByText(/—|–|N\/A/)).toBeNull();
    expect(within(current).getByLabelText("Current temperature").textContent).toBe("48°F");
    expect(within(tile(current, "Wind")).getByRole("img", { name: "from northwest" })).toBeTruthy();
    expect(within(tile(current, "Wind")).getByText("14 mph")).toBeTruthy();
    expect(within(tile(current, "Humidity")).getByText("52%")).toBeTruthy();
    expect(tile(current, "Humidity").childElementCount).toBe(2);
  });

  it("shows a MET Norway place's precipitation range with its unit, and the chance underneath", async () => {
    const { current } = await openPlace(TROMSO, {
      now: "2026-11-24T15:00:00Z",
      timeZone: "Europe/Oslo",
      responses: { metno: FIXTURES.metnoTromso },
    });

    expect(tileParts(tile(current, "Precipitation"))).toEqual({ value: "0.1\u20130.9 mm", detail: "61% chance" });
  });

  it("shows an FMI place's single amount with its unit, and the chance underneath", async () => {
    const { current } = await openPlace(HELSINKI, { responses: { fmi: WET_FMI } });

    expect(tileParts(tile(current, "Precipitation"))).toEqual({ value: "0.6 mm", detail: "70% chance" });
  });

  it("shows the precipitation chance alone as the value for an NWS place, which gives no amount", async () => {
    const { current } = await openPlace(SPRINGFIELD, {
      language: "en-US",
      responses: { nws: withNwsHourChance(FIXTURES.nwsHourly, "2026-11-24T08:00:00Z", 40) },
    });

    expect(tileNames(current)).toEqual(["Wind", "Precipitation", "Humidity"]);
    expect(tileParts(tile(current, "Precipitation"))).toEqual({ value: "40% chance", detail: null });
  });

  it("shows no precipitation tile when the current hour has an amount but a chance under 10%", async () => {
    const { current } = await openPlace(HELSINKI, {
      responses: { fmi: withFmiHour(FIXTURES.fmi, "2026-11-24T08:00:00Z", { Precipitation1h: 0.6, PoP: 9 }) },
    });

    expect(tileNames(current)).toEqual(["Wind", "Humidity", "Pressure", "Cloud cover"]);
    expect(within(current).queryByText(/chance|mm/)).toBeNull();
  });

  it("labels the condition icon with the condition name and picks the night icon after dark", async () => {
    const day = await openPlace(HELSINKI);
    const dayIcon = within(day.current).getByRole("img", { name: "Overcast" });
    expect(dayIcon.getAttribute("src")).toBe(CONDITION_ICONS.overcast.day);
    day.app.unmount();

    const night = await openPlace(HELSINKI, { now: "2026-11-24T14:00:00Z" });
    const nightIcon = within(night.current).getByRole("img", { name: "Partly cloudy" });
    expect(nightIcon.getAttribute("src")).toBe(CONDITION_ICONS["partly-cloudy"].night);
    expect(nightIcon.getAttribute("src")).not.toBe(CONDITION_ICONS["partly-cloudy"].day);
  });

  it("has a name, a day icon and a night icon for every condition", () => {
    for (const condition of CONDITIONS) {
      expect(en.conditions[condition]).toMatch(/\S/);
      expect(CONDITION_ICONS[condition].day).toMatch(/\.svg/);
      expect(CONDITION_ICONS[condition].night).toMatch(/\.svg/);
    }
  });

  it("balances how big each icon looks, since the artwork fills its canvas unevenly", () => {
    const scaleOf = (url: string) => Number(/scale\(([\d.]+)\)/.exec(conditionIconTransform(url) ?? "")?.[1]);

    for (const condition of CONDITIONS) {
      expect(scaleOf(CONDITION_ICONS[condition].day)).toBeGreaterThan(0);
      expect(scaleOf(CONDITION_ICONS[condition].night)).toBeGreaterThan(0);
    }
    expect(scaleOf(CONDITION_ICONS.clear.day)).toBeLessThan(1);
    expect(scaleOf(CONDITION_ICONS.haze.day)).toBeGreaterThan(1.1);
    expect(scaleOf(CONDITION_ICONS.clear.night)).toBeGreaterThan(1);
    expect(scaleOf(CONDITION_ICONS["partly-cloudy"].day)).toBeCloseTo(1, 1);
  });
});
