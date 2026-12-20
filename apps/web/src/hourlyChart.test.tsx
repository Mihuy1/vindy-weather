import { act, fireEvent, screen, within } from "@testing-library/react";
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

async function findChart(
  regionName = /^Next 24 hours hourly forecast/,
  chartName = /^Next 24 hours forecast chart/,
) {
  const region = await screen.findByRole("region", { name: regionName });
  const chart = within(region).getByRole("img", { name: chartName });
  return { region, chart };
}

async function openChart(options: RenderAppOptions = {}, regionName?: RegExp, chartName?: RegExp) {
  const app = await openHelsinki(options);
  return { app, ...(await findChart(regionName, chartName)) };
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

describe("hourly chart", () => {
  it("shows the hourly strip on a phone and one 24-hour chart from 1024px", async () => {
    const app = await openHelsinki({ viewportWidth: 390 });

    const strip = await screen.findByRole("region", { name: /^Next 24 hours hourly forecast/ });
    expect(within(strip).getAllByRole("listitem")).toHaveLength(24);
    expect(within(strip).queryByRole("img", { name: /^Next 24 hours forecast chart/ })).toBeNull();

    app.resizeTo(LARGER);

    const { region } = await vi.waitFor(findChart);
    expect(within(region).queryByRole("list")).toBeNull();
    expect(region.querySelector(".card-heading")).toBeNull();
    expect(readout(region).textContent).toBe("");
    expect(region.textContent).toContain("Precipitation mm · Wind m/s (gusts)");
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
      Precipitation: expect.stringMatching(/^0,6 mm · 70\s%$/),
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

    await app.user.pointer({ keys: "[TouchA>]", target: region.querySelector(".chart-footer")! });

    expect(readout(region).textContent).toBe("");
  });

  it("moves the readout hour by hour with the arrow keys while the chart has focus", async () => {
    const { app, region, chart } = await openChart();

    act(() => (chart as HTMLElement).focus());
    await app.user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");

    expect(readout(region).textContent).toMatch(/^Tue 12[.:]00/);
    expect(readoutValues(region).Precipitation).toMatch(/^0,6 mm · 70\s%$/);

    await app.user.keyboard("{ArrowRight}");

    expect(readout(region).textContent).toMatch(/^Tue 13[.:]00/);

    await app.user.keyboard("{Escape}");

    expect(readout(region).textContent).toBe("");
  });

  it("gives the source's own precipitation in the readout, and says dry only when none is forecast", async () => {
    let fmi = fmiFixture();
    fmi = withFmiHour(fmi, "2026-11-24T12:00:00Z", { Precipitation1h: 0, PoP: 20 });
    fmi = withFmiHour(fmi, "2026-11-24T13:00:00Z", { Precipitation1h: 0.04, PoP: 0 });
    const { app, region, chart } = await openChart({ responses: { fmi } });

    const shown: (string | undefined)[] = [];
    for (const index of [1, 3, 4, 5]) {
      await app.user.hover(hourColumn(chart, index));
      shown.push(readoutValues(region).Precipitation?.replace(/\s/g, " "));
    }

    expect(shown).toEqual(["Dry", "0,8 mm · 9 %", "0 mm · 20 %", "<0,1 mm"]);
  });

  it("follows a finger dragged sideways across the chart and keeps the hour it stopped on", async () => {
    const { region, chart } = await openChart();
    vi.spyOn(chart.parentElement!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 960, 276));
    const touch = { pointerId: 1, pointerType: "touch" };

    fireEvent.pointerDown(hourColumn(chart, 2), { ...touch, clientX: 120, clientY: 100 });
    fireEvent.pointerMove(window, { ...touch, clientX: 500, clientY: 104 });
    expect(readout(region).textContent).toMatch(/^Tue 22[.:]00/);

    fireEvent.pointerMove(window, { ...touch, clientX: 955, clientY: 104 });
    fireEvent.pointerUp(window, { ...touch, clientX: 955, clientY: 104 });
    expect(readout(region).textContent).toMatch(/^Wed 9[.:]00/);
  });

  it("prioritizes the precipitation peak and keeps adjacent labels with enough vertical space", async () => {
    let fmi = fmiFixture();
    fmi = withFmiHour(fmi, "2026-11-24T13:00:00Z", { Precipitation1h: 2.3, PoP: 80 });
    fmi = withFmiHour(fmi, "2026-11-24T14:00:00Z", { Precipitation1h: 5.1, PoP: 90 });
    fmi = withFmiHour(fmi, "2026-11-24T15:00:00Z", { Precipitation1h: 14.7, PoP: 95 });
    fmi = withFmiHour(fmi, "2026-11-24T16:00:00Z", { Precipitation1h: 0.5, PoP: 80 });
    const { chart } = await openChart(
      { language: "fi-FI", responses: { fmi } },
      /^Seuraavat 48 tuntia/,
      /^48 tunnin ennustekaavio/,
    );

    const labels = [...chart.querySelectorAll(".day-chart-mm")].map((node) => node.textContent);
    expect(labels).toEqual(["0,6", "2,3", "14,7", "0,5"]);
  });

  it("omits a short bar's precipitation label when it would collide with an adjacent taller bar", async () => {
    let fmi = fmiFixture();
    fmi = withFmiHour(fmi, "2026-11-24T13:00:00Z", { Precipitation1h: 1, PoP: 80 });
    fmi = withFmiHour(fmi, "2026-11-24T14:00:00Z", { Precipitation1h: 11, PoP: 90 });
    fmi = withFmiHour(fmi, "2026-11-24T15:00:00Z", { Precipitation1h: 15, PoP: 95 });
    const { chart } = await openChart(
      { language: "fi-US", responses: { fmi } },
      /^Seuraavat 48 tuntia/,
      /^48 tunnin ennustekaavio/,
    );

    const labels = [...chart.querySelectorAll(".day-chart-mm")].map((node) => node.textContent);
    expect(labels).toEqual(["0,02", "0,59"]);
  });
});
