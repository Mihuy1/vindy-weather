import { screen, within } from "@testing-library/react";
import type { Forecast } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES_KEY, type Place } from "./store/places.ts";
import { renderApp, type AppHarness } from "./test/harness.tsx";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const HELSINKI_PLACE: Place = {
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

const HELSINKI_FORECAST = { source: "fmi", lat: "60.1695", lon: "24.9355", tz: "Europe/Helsinki" };

async function addHelsinki(app: AppHarness) {
  await app.user.type(screen.getByRole("searchbox", { name: "Search for a place" }), "Helsinki");
  const results = await screen.findByRole("list", { name: "Places found" });
  await app.user.click(within(results).getByRole("button", { name: /^Helsinki\s*Uusimaa/ }));
  await screen.findByRole("heading", { level: 1, name: "Helsinki" });
}

async function helsinkiCelsius(app: AppHarness): Promise<number> {
  const res = await app.backend.request(`/api/forecast?${new URLSearchParams(HELSINKI_FORECAST)}`);
  return ((await res.json()) as Forecast).current.temperature!;
}

function whole(value: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(Math.round(value) || 0);
}

async function temperature() {
  return (await screen.findByLabelText("Current temperature")).textContent;
}

async function openSettings(app: AppHarness) {
  await app.user.click(screen.getByRole("button", { name: "Settings" }));
  await screen.findByRole("heading", { level: 1, name: "Settings" });
}

async function closeSettings(app: AppHarness) {
  await app.user.click(screen.getByRole("button", { name: "Back" }));
  await screen.findByRole("heading", { level: 1, name: "Helsinki" });
}

function group(name: string) {
  return screen.getByRole("group", { name: new RegExp(`^${name}`) });
}

function option(groupName: string, label: string) {
  return within(group(groupName)).getByRole("radio", { name: label }) as HTMLInputElement;
}

function checked(groupName: string): string {
  const radio = within(group(groupName))
    .getAllByRole("radio")
    .find((input) => (input as HTMLInputElement).checked);
  return radio ? radio.getAttribute("value")! : "";
}

describe("unit settings", () => {
  it("switches to imperial instantly, without fetching anything", async () => {
    const app = await renderApp({ language: "en-FI" });
    await addHelsinki(app);
    const celsius = await helsinkiCelsius(app);
    expect(await temperature()).toBe(`${whole(celsius)}°C`);

    await openSettings(app);
    expect(checked("Unit system")).toBe("metric");
    expect(group("Unit system").textContent).toContain("°C, mm, hPa");
    const callsBefore = app.apiCalls.length;
    const upstreamBefore = app.upstream.calls.length;

    await app.user.click(option("Unit system", "Imperial"));

    expect(checked("Unit system")).toBe("imperial");
    expect(group("Unit system").textContent).toContain("°F, in, inHg");
    await closeSettings(app);
    expect(await temperature()).toBe(`${whole((celsius * 9) / 5 + 32)}°F`);
    expect(app.apiCalls).toHaveLength(callsBefore);
    expect(app.upstream.calls).toHaveLength(upstreamBefore);
  });

  it("keeps a picked wind speed unit when the unit system changes", async () => {
    const app = await renderApp({ language: "en-FI" });
    await addHelsinki(app);
    await openSettings(app);
    expect(checked("Wind speed")).toBe("m/s");

    await app.user.click(option("Wind speed", "km/h"));
    await app.user.click(option("Unit system", "Imperial"));

    expect(checked("Wind speed")).toBe("km/h");
    expect(group("Wind speed").textContent).not.toContain("Follows the unit system");
    await app.user.click(option("Unit system", "Metric"));
    expect(checked("Wind speed")).toBe("km/h");
  });

  it("lets an unpicked wind speed unit follow the unit system", async () => {
    const app = await renderApp({ language: "en-FI" });
    await addHelsinki(app);
    await openSettings(app);
    expect(checked("Wind speed")).toBe("m/s");
    expect(group("Wind speed").textContent).toContain("Follows the unit system");

    await app.user.click(option("Unit system", "Imperial"));
    expect(checked("Wind speed")).toBe("mph");

    await app.user.click(option("Unit system", "Metric"));
    expect(checked("Wind speed")).toBe("m/s");
  });

  it("pins the shown wind speed unit when it is picked again", async () => {
    const app = await renderApp({ language: "en-FI" });
    await addHelsinki(app);
    await openSettings(app);

    await app.user.click(option("Wind speed", "m/s"));
    await app.user.click(option("Unit system", "Imperial"));

    expect(checked("Wind speed")).toBe("m/s");
  });

  it("can be operated with the keyboard", async () => {
    const app = await renderApp({ language: "en-FI" });
    await addHelsinki(app);
    await openSettings(app);

    option("Unit system", "Metric").focus();
    await app.user.keyboard("{ArrowRight}");

    expect(checked("Unit system")).toBe("imperial");
    expect(document.activeElement).toBe(option("Unit system", "Imperial"));
  });

  it("keeps the settings across a restart", async () => {
    const app = await renderApp({ language: "en-FI" });
    await addHelsinki(app);
    const celsius = await helsinkiCelsius(app);
    await openSettings(app);
    await app.user.click(option("Unit system", "Imperial"));
    await app.user.click(option("Wind speed", "km/h"));

    expect(await app.storedPlaces()).toMatchObject({ unitSystem: "imperial", windSpeedUnit: "km/h" });
    await app.remount();

    expect(await temperature()).toBe(`${whole((celsius * 9) / 5 + 32)}°F`);
    await openSettings(app);
    expect(checked("Unit system")).toBe("imperial");
    expect(checked("Wind speed")).toBe("km/h");
  });
});

describe("sources and attributions", () => {
  const credits = [
    ["FMI", "Finnish Meteorological Institute, CC BY 4.0", "https://en.ilmatieteenlaitos.fi/open-data-licence"],
    ["SMHI", "SMHI, CC BY 4.0", "https://opendata.smhi.se/metfcst/snow1gv1/"],
    ["MET Norway", "Data from MET Norway", "https://api.met.no/doc/License"],
    ["NWS", "National Weather Service", "https://www.weather.gov/"],
    ["DWD", "Based on data from Deutscher Wetterdienst", "https://www.dwd.de/EN/service/legal_notice/legal_notice.html"],
    ["DWD", "Bright Sky", "https://brightsky.dev/"],
    ["Met Éireann", "Copyright Met Éireann · Source met.ie", "https://www.met.ie/"],
    ["Met Éireann", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
    [
      "Met Éireann",
      "Met Éireann Custom Open Data Licence",
      "https://www.met.ie/about-us/specialised-services/open-data",
    ],
    ["Open-Meteo", "Weather data by Open-Meteo.com", "https://open-meteo.com/"],
    ["Open-Meteo", "Place search by Open-Meteo.com (GeoNames)", "https://open-meteo.com/en/docs/geocoding-api"],
    ["Keskkonnaagentuur", "Keskkonnaagentuur", "https://www.ilmateenistus.ee/"],
    ["Keskkonnaagentuur", "MeteoAlarm", "https://www.meteoalarm.org/"],
    [
      "Tailte Éireann",
      "Tailte Éireann, CC BY 4.0",
      "https://data-osi.opendata.arcgis.com/datasets/7ef9c5102d61424295e98505a00251ea_0",
    ],
    ["GeoNames", "GeoNames, CC BY 4.0", "https://www.geonames.org/"],
    ["OpenStreetMap", "© OpenStreetMap contributors", "https://www.openstreetmap.org/copyright"],
    ["Meteocons", "MIT License", "https://github.com/basmilius/weather-icons"],
  ] as const;

  it("lists every source and service with its credit and link, and back returns to settings", async () => {
    const app = await renderApp({ language: "en-GB" });
    await addHelsinki(app);
    await openSettings(app);
    const callsBefore = app.apiCalls.length;

    await app.user.click(screen.getByRole("button", { name: "Sources and attributions" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Sources and attributions" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "Sources and attributions" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.querySelector("b")?.textContent)).toEqual([
      "FMI",
      "SMHI",
      "MET Norway",
      "NWS",
      "DWD",
      "Met Éireann",
      "Open-Meteo",
      "Keskkonnaagentuur",
      "Tailte Éireann",
      "GeoNames",
      "OpenStreetMap",
      "Meteocons",
    ]);
    for (const [name, text, url] of credits) {
      const item = items.find((entry) => entry.querySelector("b")?.textContent === name)!;
      expect(within(item).getByRole("link", { name: text }).getAttribute("href")).toBe(url);
    }
    expect(within(items[0]!).getByText("Official forecasts · Finland")).toBeTruthy();
    expect(within(items[4]!).getByText("Official forecasts · Germany via Bright Sky")).toBeTruthy();
    expect(within(items[5]!).getByText("Official forecasts · Ireland")).toBeTruthy();
    expect(within(items[5]!).getByText("Forecast data has been modified from the original.")).toBeTruthy();
    expect(
      within(items[5]!).getByText(
        "Met Éireann does not accept any liability whatsoever for any error or omission in the data, their availability, or for any loss or damage arising from their use.",
      ),
    ).toBeTruthy();
    expect(within(items[6]!).getByText("Forecasts and place search · Aggregator")).toBeTruthy();
    expect(within(items[7]!).getByText("Official warnings · Estonia via MeteoAlarm")).toBeTruthy();
    expect(within(items[8]!).getByText("County boundaries for warnings in Ireland, simplified from the original")).toBeTruthy();
    expect(within(items[8]!).getByText(/should be used for reference purposes only/)).toBeTruthy();
    expect(app.apiCalls).toHaveLength(callsBefore);

    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
  });
  it.each([
    ["fi-FI", "Asetukset", "Lähteet ja lähdemerkinnät", "Lähteet ja lähdemerkinnät", "Viralliset ennusteet · Irlanti", "Irlannin kreivikuntien rajat varoituksiin, alkuperäisestä yksinkertaistettuina"],
    ["sv-SE", "Inställningar", "Källor och licenser", "Källor och licenser", "Officiella prognoser · Irland", "Grevskapsgränser för varningar i Irland, förenklade från originalet"],
    ["nb-NO", "Innstillinger", "Kilder og kreditering", "Kilder og kreditering", "Offisielle værvarsler · Irland", "Fylkesgrenser for farevarsler i Irland, forenklet fra originalen"],
  ])(
    "credits Met Éireann and Tailte Éireann in %s, with their own statements left as written",
    async (language, settings, sources, title, metieUse, tailteUse) => {
      const app = await renderApp({
        language,
        stored: { [PLACES_KEY]: { version: 3, places: [HELSINKI_PLACE], lastViewedPlaceId: HELSINKI_PLACE.id } },
      });
      await app.user.click(await screen.findByRole("button", { name: settings }));
      await app.user.click(await screen.findByRole("button", { name: sources }));

      const items = within(await screen.findByRole("list", { name: title })).getAllByRole("listitem");
      const metie = items.find((item) => item.querySelector("b")?.textContent === "Met Éireann")!;
      const tailte = items.find((item) => item.querySelector("b")?.textContent === "Tailte Éireann")!;
      expect(within(metie).getByText(metieUse)).toBeTruthy();
      expect(within(metie).getByRole("link", { name: "Copyright Met Éireann · Source met.ie" })).toBeTruthy();
      expect(within(metie).getByRole("link", { name: "CC BY 4.0" })).toBeTruthy();
      expect(within(metie).getByText("Forecast data has been modified from the original.")).toBeTruthy();
      expect(within(metie).getByText(/^Met Éireann does not accept any liability/)).toBeTruthy();
      expect(within(tailte).getByText(tailteUse)).toBeTruthy();
      expect(within(tailte).getByText(/should be used for reference purposes only/)).toBeTruthy();
    },
  );
});
