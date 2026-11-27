import { act, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { FIXTURES, withFmiHour } from "./test/fixtures.ts";
import { renderApp, type RenderAppOptions } from "./test/harness.tsx";

const LARGER = 1024;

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

const WET_HOUR = "2026-11-24T10:00:00Z";
const UNLIKELY_HOUR = "2026-11-24T11:00:00Z";

function fmiFixture(values: Readonly<Record<string, number>> = {}) {
  const startMs = Date.parse("2026-11-24T08:00:00Z");
  let fixture = FIXTURES.fmi;
  for (let hour = 0; hour < 48; hour += 1) {
    const iso = new Date(startMs + hour * 60 * 60 * 1000).toISOString().replace(".000Z", "Z");
    fixture = withFmiHour(fixture, iso, { Precipitation1h: 0, PoP: 0 });
  }
  fixture = withFmiHour(fixture, WET_HOUR, {
    SmartSymbol: 37,
    Temperature: 3.4,
    FeelsLike: -1.2,
    Precipitation1h: 0.6,
    PoP: 70,
    WindSpeedMS: 6,
    WindDirection: 225,
    HourlyMaximumGust: 11,
    ...values,
  });
  return withFmiHour(fixture, UNLIKELY_HOUR, { Precipitation1h: 0.8, PoP: 9 });
}

function openHelsinki(options: RenderAppOptions = {}) {
  return renderApp({
    viewportWidth: LARGER,
    language: "en-FI",
    timeZone: "Europe/Helsinki",
    responses: { fmi: fmiFixture() },
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places: [HELSINKI], lastViewedPlaceId: HELSINKI.id } },
  });
}

async function findChart() {
  const region = await screen.findByRole("region", { name: /^Next 48 hours/ });
  const chart = within(region).getByRole("img", { name: /^48-hour forecast chart/ });
  return { region, chart };
}

async function openChart(options: RenderAppOptions = {}) {
  const app = await openHelsinki(options);
  return { app, ...(await findChart()) };
}

function hourColumn(chart: Element, index: number): Element {
  const column = chart.querySelectorAll("[data-hour-index]")[index];
  if (!column) throw new Error(`The chart has no hour ${index}`);
  return column;
}

function readout(region: HTMLElement): HTMLElement {
  return within(region).getByRole("status");
}

function readoutValues(region: HTMLElement): Record<string, string> {
  const terms = [...readout(region).querySelectorAll("dt")];
  return Object.fromEntries(terms.map((term) => [term.textContent, term.nextElementSibling?.textContent?.trim() ?? ""]));
}

describe("48-hour chart", () => {
  it("shows the hourly strip on a phone and one 48-hour chart from 1024px", async () => {
    const app = await openHelsinki({ viewportWidth: 390 });

    const strip = await screen.findByRole("region", { name: /^Next 48 hours/ });
    expect(within(strip).getAllByRole("listitem")).toHaveLength(48);
    expect(within(strip).queryByRole("img", { name: /^48-hour forecast chart/ })).toBeNull();

    app.resizeTo(LARGER);

    const { region } = await vi.waitFor(findChart);
    expect(within(region).queryByRole("list")).toBeNull();
    expect(readout(region).textContent).toBe("");
    expect(region.textContent).toContain("Precipitation mm · Wind m/s (gusts)");
  });

  it("names the place's time zone in the heading when it differs from the device's", async () => {
    const { region } = await openChart({ timeZone: "America/New_York" });

    expect(within(region).getByRole("heading", { level: 2 }).textContent).toBe("Next 48 hours · Helsinki time");
  });

  it("shows a readout of the hour under the mouse, and hides it when the pointer leaves", async () => {
    const { app, region, chart } = await openChart();

    await app.user.hover(hourColumn(chart, 2));

    const shown = readout(region);
    expect(shown.textContent).toMatch(/^Tue 12[.:]00/);
    expect(shown.textContent).toContain("3°");
    expect(shown.textContent).toContain("Light rain");
    expect(readoutValues(region)).toEqual({
      "Feels like": "-1°",
      Precipitation: "0,6 mm",
      Chance: expect.stringMatching(/^70\s%$/),
      Wind: "6 m/s SW",
      Gusts: "11 m/s",
    });
    expect(within(shown).getByRole("img", { name: "from southwest" })).toBeTruthy();

    await app.user.unhover(chart);

    expect(readout(region).textContent).toBe("");
  });

  it("keeps a tapped hour's readout after the pointer leaves, until a tap outside the chart", async () => {
    const { app, region, chart } = await openChart();

    await app.user.click(hourColumn(chart, 2));
    await app.user.unhover(chart);

    expect(readout(region).textContent).toMatch(/^Tue 12[.:]00/);

    await app.user.click(within(region).getByRole("heading", { level: 2 }));

    expect(readout(region).textContent).toBe("");
  });

  it("moves the readout hour by hour with the arrow keys while the chart has focus", async () => {
    const { app, region, chart } = await openChart();

    act(() => (chart as HTMLElement).focus());
    await app.user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");

    expect(readout(region).textContent).toMatch(/^Tue 12[.:]00/);
    expect(readoutValues(region).Precipitation).toBe("0,6 mm");

    await app.user.keyboard("{ArrowRight}");

    expect(readout(region).textContent).toMatch(/^Tue 13[.:]00/);

    await app.user.keyboard("{Escape}");

    expect(readout(region).textContent).toBe("");
  });

  it("leaves out the precipitation of an hour under 10% chance", async () => {
    const { app, region, chart } = await openChart();

    act(() => (chart as HTMLElement).focus());
    await app.user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");

    const values = readoutValues(region);
    expect(readout(region).textContent).toMatch(/^Tue 13[.:]00/);
    expect(values).not.toHaveProperty("Precipitation");
    expect(values).not.toHaveProperty("Chance");
    expect(readout(region).textContent).not.toMatch(/mm|—/);
  });

  it("leaves out values the source doesn't give", async () => {
    const { app, region, chart } = await openChart({
      responses: { fmi: fmiFixture({ FeelsLike: NaN, HourlyMaximumGust: NaN }) },
    });

    await app.user.hover(hourColumn(chart, 2));

    const values = readoutValues(region);
    expect(Object.keys(values)).toEqual(["Precipitation", "Chance", "Wind"]);
    expect(readout(region).textContent).not.toContain("—");
  });

  it("shows the readout and heading in imperial units", async () => {
    const { app, region, chart } = await openChart({ language: "en-US" });

    expect(region.textContent).toContain("Precipitation in · Wind mph (gusts)");

    await app.user.hover(hourColumn(chart, 2));

    expect(readout(region).textContent).toMatch(/^Tue 12:00\sPM/);
    expect(readout(region).textContent).toContain("38°");
    expect(readoutValues(region)).toEqual({
      "Feels like": "30°",
      Precipitation: "0.02 in",
      Chance: "70%",
      Wind: "13 mph SW",
      Gusts: "25 mph",
    });
  });
});
