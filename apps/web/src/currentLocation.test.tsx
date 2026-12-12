import { act, screen, within } from "@testing-library/react";
import type { Coordinates } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_VERSION, PLACES_KEY, type Place, type StoredPlaces } from "./store/places.ts";
import { pullDown, renderApp, type AppHarness } from "./test/harness.tsx";

const MINUTE_MS = 60_000;

const HELSINKI: Coordinates = { lat: 60.1699, lon: 24.9384 };
const HELSINKI_NEARBY: Coordinates = { lat: 60.1712, lon: 24.9421 };
const UTSJOKI: Coordinates = { lat: 69.9076, lon: 27.0252 };
const NEW_YORK: Coordinates = { lat: 40.7128, lon: -74.006 };
const BALTIC_SEA: Coordinates = { lat: 55.5012, lon: 17.0021 };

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

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function useMyLocation(app: AppHarness) {
  await app.user.click(screen.getByRole("button", { name: "Use my location" }));
}

async function storedPlaces(app: AppHarness): Promise<readonly Place[]> {
  const stored = (await app.storedPlaces()) as StoredPlaces | undefined;
  return stored?.places ?? [];
}

async function bringToForeground() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    window.dispatchEvent(new Event("focus"));
  });
}

async function addCurrentLocation(app: AppHarness, name = "Helsinki") {
  await useMyLocation(app);
  await screen.findByRole("heading", { level: 1, name });
  await screen.findByLabelText("Current temperature");
}

async function moveTo(app: AppHarness, coordinates: Coordinates) {
  app.geolocation.setting = { coordinates };
  app.clock.advance(61 * MINUTE_MS);
  await bringToForeground();
}

async function openSettings(app: AppHarness) {
  await app.user.click(screen.getByRole("button", { name: "Settings" }));
  await screen.findByRole("heading", { level: 1, name: "Settings" });
}

describe("current location", () => {
  it("asks for the position only when tapped and names the place from Nominatim", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI }, timeZone: "Europe/Mariehamn" });
    expect(app.geolocation.requests).toBe(0);

    await addCurrentLocation(app);

    expect(app.geolocation.requests).toBe(1);
    expect(app.apiCallsTo("/api/reverse")).toEqual(["/api/reverse?lat=60.17&lon=24.94&lang=en"]);
    expect(app.apiCallsTo("/api/sources")).toHaveLength(1);
    expect(app.apiCallsTo("/api/sources")[0]).toContain("country=FI");
    expect(screen.getByText("FMI · Official · Finland")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Current location, Helsinki" })).toBeTruthy();
    const credit = screen.getByRole("link", { name: "© OpenStreetMap contributors" });
    expect(credit.getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");
    expect(new URL(app.apiCallsTo("/api/forecast")[0]!, "http://vindy.test").searchParams.get("tz")).toBe(
      "Europe/Mariehamn",
    );

    const places = await storedPlaces(app);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      name: "Helsinki",
      country: "FI",
      coordinates: HELSINKI,
      timeZone: "Europe/Mariehamn",
      source: "fmi",
      isCurrentLocation: true,
      nameAttribution: { text: "© OpenStreetMap contributors" },
    });
    expect(places[0]!.sourcePicked).toBeUndefined();
    expect(((await app.storedPlaces()) as StoredPlaces).version).toBe(CURRENT_VERSION);
  });

  it("is added only once and stays first, before saved places", async () => {
    const app = await renderApp({
      geolocation: { coordinates: HELSINKI },
      stored: {
        [PLACES_KEY]: {
          version: CURRENT_VERSION,
          places: [SPRINGFIELD],
          lastViewedPlaceId: SPRINGFIELD.id,
          unitSystem: null,
          windSpeedUnit: null,
        },
      },
    });

    await openSettings(app);
    await useMyLocation(app);
    await screen.findByRole("heading", { level: 1, name: "Helsinki" });

    const dots = within(screen.getByRole("navigation", { name: "Places" })).getAllByRole("button");
    expect(dots.map((dot) => dot.getAttribute("aria-label"))).toEqual(["Current location, Helsinki", "Springfield"]);

    app.swipeTo(SPRINGFIELD.id);
    await openSettings(app);
    const list = screen.getByRole("list", { name: "Places" });
    expect(within(list).getAllByRole("listitem")[0]!.textContent).toContain("Current location");
    expect(within(list).getAllByRole("listitem")[0]!.textContent).toContain("Helsinki · FMI");
    expect(screen.getByRole("link", { name: "© OpenStreetMap contributors" })).toBeTruthy();

    await useMyLocation(app);
    await screen.findByRole("navigation", { name: "Places" });

    expect(screen.getByRole("button", { name: "Current location, Helsinki" }).getAttribute("aria-current")).toBe(
      "true",
    );
    expect(app.geolocation.requests).toBe(1);
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(1);
    const places = await storedPlaces(app);
    expect(places.map((place) => place.name)).toEqual(["Helsinki", "Springfield"]);
    expect(places.filter((place) => place.isCurrentLocation)).toHaveLength(1);
  });

  it("ignores a second tap while the first is still finding the place", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    const button = screen.getByRole("button", { name: "Use my location" });

    await act(async () => {
      button.click();
      button.click();
    });
    await screen.findByRole("heading", { level: 1, name: "Helsinki" });

    expect(app.geolocation.requests).toBe(1);
    expect(await storedPlaces(app)).toHaveLength(1);
  });

  it("adds nothing and explains how to allow access when permission is denied", async () => {
    const app = await renderApp({ geolocation: "denied" });

    await useMyLocation(app);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Location access is blocked");
    expect(alert.textContent).toContain("allow location access for this site in your browser's settings");
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(0);
    expect(await storedPlaces(app)).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Use my location" })).toBeTruthy();
  });

  it("says when no place is found at the position", async () => {
    const app = await renderApp({ geolocation: { coordinates: BALTIC_SEA } });

    await useMyLocation(app);

    expect((await screen.findByRole("alert")).textContent).toBe("No place found here");
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(1);
    expect(app.apiCallsTo("/api/sources")).toHaveLength(0);
    expect(await storedPlaces(app)).toHaveLength(0);
  });

  it("says when the instance has current location turned off", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI }, nominatimUrl: null });

    await useMyLocation(app);

    expect((await screen.findByRole("alert")).textContent).toBe("Current location isn't available on this instance");
    expect(app.upstream.callsTo("nominatim")).toHaveLength(0);
    expect(await storedPlaces(app)).toHaveLength(0);
  });

  it("says when Nominatim isn't responding and allows retrying", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    app.upstream.fail("nominatim", 1);

    await useMyLocation(app);

    expect((await screen.findByRole("alert")).textContent).toBe("Nominatim isn't responding. Try again.");
    expect(await storedPlaces(app)).toHaveLength(0);

    await useMyLocation(app);

    expect(await screen.findByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
  });

  it("shows that location access is off after it's revoked, and removes the place from there", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app);

    app.geolocation.setting = "denied";
    app.clock.advance(61 * MINUTE_MS);
    await bringToForeground();

    expect(await screen.findByText("Location access is off")).toBeTruthy();
    expect(screen.queryByLabelText("Current temperature")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Helsinki" })).toBeTruthy();
    expect(await storedPlaces(app)).toHaveLength(1);

    await app.user.click(screen.getByRole("button", { name: "Remove current location" }));

    expect(await screen.findByRole("button", { name: "Use my location" })).toBeTruthy();
    expect(await storedPlaces(app)).toHaveLength(0);
  });

  it("can also be removed from its source picker", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app);

    await openSettings(app);
    await app.user.click(
      within(screen.getByRole("list", { name: "Places" })).getByRole("button", { name: /^Current location/ }),
    );
    expect(await screen.findByRole("link", { name: "© OpenStreetMap contributors" })).toBeTruthy();
    await app.user.click(await screen.findByRole("button", { name: "Remove place" }));

    expect(await screen.findByRole("button", { name: "Use my location" })).toBeTruthy();
    expect(await storedPlaces(app)).toHaveLength(0);
  });

  it("reads the position again on refresh but looks the place up again only after moving about 1 km", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app);

    await moveTo(app, HELSINKI_NEARBY);
    await vi.waitFor(() => expect(app.apiCallsTo("/api/forecast")).toHaveLength(2));
    await vi.waitFor(() => expect(app.geolocation.requests).toBe(2));
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(1);

    app.geolocation.setting = { coordinates: UTSJOKI };
    pullDown(screen.getByRole("article", { name: "Helsinki" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Utsjoki" })).toBeTruthy();
    expect(app.apiCallsTo("/api/reverse")).toEqual([
      "/api/reverse?lat=60.17&lon=24.94&lang=en",
      "/api/reverse?lat=69.91&lon=27.03&lang=en",
    ]);
    expect(app.apiCallsTo("/api/sources")).toHaveLength(1);
    expect(screen.getByText("FMI · Official · Finland")).toBeTruthy();
    const places = await storedPlaces(app);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ name: "Utsjoki", country: "FI", coordinates: UTSJOKI, source: "fmi" });
  });

  it("switches an untouched place source to the new country's default source", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app);

    await moveTo(app, NEW_YORK);

    expect(await screen.findByRole("heading", { level: 1, name: "New York" })).toBeTruthy();
    expect(await screen.findByText("NWS · Official · United States")).toBeTruthy();
    await screen.findByLabelText("Current temperature");
    expect((await storedPlaces(app))[0]).toMatchObject({ name: "New York", country: "US", source: "nws" });
    expect(app.apiCallsTo("/api/forecast").at(-1)).toContain("source=nws");
  });

  async function pickSource(app: AppHarness, sourceName: RegExp) {
    await openSettings(app);
    await app.user.click(
      within(screen.getByRole("list", { name: "Places" })).getByRole("button", { name: /^Current location/ }),
    );
    const sources = await screen.findByRole("list", { name: "Source" });
    await app.user.click(within(sources).getByRole("button", { name: sourceName }));
    await screen.findByRole("navigation", { name: "Places" });
    await screen.findByLabelText("Current temperature");
  }

  it("keeps a picked place source that still covers the new position", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app);
    await pickSource(app, /^MET Norway/);

    await moveTo(app, NEW_YORK);

    expect(await screen.findByRole("heading", { level: 1, name: "New York" })).toBeTruthy();
    expect(screen.getByText("MET Norway · Official · Norway")).toBeTruthy();
    expect((await storedPlaces(app))[0]).toMatchObject({ country: "US", source: "metno", sourcePicked: true });
  });

  it("falls back to the new default when a picked place source doesn't cover the new position", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app);
    await pickSource(app, /^SMHI/);

    await moveTo(app, NEW_YORK);

    expect(await screen.findByRole("heading", { level: 1, name: "New York" })).toBeTruthy();
    expect(await screen.findByText("NWS · Official · United States")).toBeTruthy();
    const [place] = await storedPlaces(app);
    expect(place).toMatchObject({ country: "US", source: "nws" });
    expect(place!.sourcePicked).toBeUndefined();
  });
});
