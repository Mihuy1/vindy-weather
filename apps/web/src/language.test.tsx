import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PLACES_KEY, type Place } from "./store/places.ts";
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

const STOCKHOLM: Place = {
  id: "place-stockholm",
  name: "Stockholm",
  region: "Stockholm",
  country: "SE",
  countryName: "Sweden",
  coordinates: { lat: 59.3293, lon: 18.0686 },
  timeZone: "Europe/Stockholm",
  source: "smhi",
  openMeteoId: "2673730",
};

function stored(places: Place[], lastViewedPlaceId = places[0]!.id) {
  return {
    [PLACES_KEY]: {
      version: 3,
      places,
      lastViewedPlaceId,
      unitSystem: null,
      windSpeedUnit: null,
      placeNavigation: null,
    },
  };
}

async function openHelsinki(options: RenderAppOptions) {
  const app = await renderApp({
    stored: stored([HELSINKI]),
    ...options,
  });
  await screen.findByRole("heading", { level: 1, name: "Helsinki" });
  return app;
}

describe("automatic UI language", () => {
  it("opens in Finnish for fi-FI and sets html lang", async () => {
    await openHelsinki({ language: "fi-FI" });

    expect(document.documentElement.lang).toBe("fi");
    expect(await screen.findByRole("region", { name: "Sää nyt" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Seuraavat 48 tuntia" })).toBeTruthy();
    expect(screen.getByText(/Ilmatieteen laitos/)).toBeTruthy();
  });

  it("picks the first supported language from the browser list and uses Swedish unit summaries", async () => {
    const app = await openHelsinki({ language: ["de-DE", "sv-SE"] });

    expect(document.documentElement.lang).toBe("sv");
    expect(await screen.findByRole("region", { name: "Aktuellt väder" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Kommande 48 timmar" })).toBeTruthy();

    await app.user.click(screen.getByRole("button", { name: "Inställningar" }));
    await screen.findByRole("heading", { level: 1, name: "Inställningar" });
    const unitGroup = screen.getByRole("group", { name: /^Enhetssystem/ });
    expect(unitGroup.textContent).toContain("°C, mm, hPa");

    await app.user.click(within(unitGroup).getByRole("radio", { name: "Imperiella enheter" }));
    expect(unitGroup.textContent).toContain("°F, tum, inHg");
  });

  it("opens in Norwegian Bokmål for nn", async () => {
    await openHelsinki({ language: "nn" });

    expect(document.documentElement.lang).toBe("nb");
    expect(await screen.findByRole("region", { name: "Været nå" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Neste 48 timer" })).toBeTruthy();
  });

  it("falls back to English when no preferred language is supported", async () => {
    await openHelsinki({ language: ["de-DE", "ja-JP"] });

    expect(document.documentElement.lang).toBe("en");
    expect(await screen.findByRole("region", { name: "Current conditions" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Next 48 hours" })).toBeTruthy();
  });

  it("shows country names in the UI language in search results and the places list", async () => {
    const app = await renderApp({
      language: "fi-FI",
      stored: stored([HELSINKI, STOCKHOLM]),
    });
    await screen.findByRole("heading", { level: 1, name: "Helsinki" });

    await app.user.click(screen.getByRole("button", { name: "Asetukset" }));
    await screen.findByRole("heading", { level: 1, name: "Asetukset" });

    const placesList = screen.getByRole("list", { name: "Paikat" });
    expect(within(placesList).getByText("Ruotsi · SMHI")).toBeTruthy();
    expect(within(placesList).queryByText(/Sweden/)).toBeNull();

    await app.user.type(screen.getByRole("searchbox", { name: "Hae paikkaa" }), "Helsinki");
    const results = await screen.findByRole("list", { name: "Löydetyt paikat" });
    expect(within(results).getByRole("button", { name: /^Helsinki\s*Uusimaa, Suomi$/ })).toBeTruthy();
    expect(within(results).queryByText(/Finland/)).toBeNull();
  });

  it("uses the lowercase mid-sentence today in the daily forecast intervals region", async () => {
    const app = await openHelsinki({
      language: "fi-FI",
      viewportWidth: 1024,
      timeZone: "Europe/Helsinki",
    });

    const daily = await screen.findByRole("region", { name: /^\d+ päivän ennuste$/ });
    const todayButton = within(daily).getByRole("button", { name: /^Tänään/ });
    await app.user.click(todayButton);

    expect(within(daily).getByRole("region", { name: "Ennusteen aikavälit, tänään" })).toBeTruthy();
  });
});
