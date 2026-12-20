import { act, screen, within } from "@testing-library/react";
import type { Coordinates } from "@vindy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyUiLanguage } from "./i18n/index.ts";
import { CURRENT_VERSION, PLACES_KEY, type Place, type StoredPlaces } from "./store/places.ts";
import { FIXTURES, withFmiWarnings } from "./test/fixtures.ts";
import { pullDown, renderApp, type AppHarness } from "./test/harness.tsx";

const MINUTE_MS = 60_000;

const VALLIKALLIO_RAW: Coordinates = { lat: 60.226134, lon: 24.816362 };
const VALLIKALLIO: Coordinates = { lat: 60.22613, lon: 24.81636 };
const VALLIKALLIO_SAME_NAME: Coordinates = { lat: 60.22634, lon: 24.81612 };
const VALLIKALLIO_OTHER_NAME: Coordinates = { lat: 60.22731, lon: 24.81636 };
const HELSINKI: Coordinates = { lat: 60.17041, lon: 24.94032 };
const NEW_YORK: Coordinates = { lat: 40.71042, lon: -74.00964 };
const BALTIC_SEA: Coordinates = { lat: 55.50032, lon: 17.00021 };

function editedVallikallio(
  url: URL,
  edit: (address: Record<string, unknown>) => void,
) {
  const parsed = JSON.parse(FIXTURES.nominatim.vallikallio.body) as {
    address: Record<string, unknown>;
  };
  edit(parsed.address);
  return {
    meta: { ...FIXTURES.nominatim.vallikallio.meta, url: url.toString() },
    body: JSON.stringify(parsed),
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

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

const THREE_WARNINGS = (() => {
  const edited = withFmiWarnings(FIXTURES.fmiWarnings, [
    { event: "Wind warning", level: "orange", onset: "2026-11-24T07:00:00+02:00", ends: "2026-11-27T06:00:00+02:00" },
    { event: "Rain warning", level: "red", onset: "2026-11-24T07:00:00+02:00", ends: "2026-11-27T06:00:00+02:00" },
    {
      event: "Traffic weather warning",
      level: "yellow",
      onset: "2026-11-24T07:00:00+02:00",
      ends: "2026-11-27T06:00:00+02:00",
    },
  ]);
  return {
    meta: edited.meta,
    body: edited.body.replaceAll(/<polygon>[^<]+<\/polygon>/g, "<polygon>59,20 71,20 71,32 59,32 59,20</polygon>"),
  };
})();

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

async function addCurrentLocation(app: AppHarness, name = "Vallikallio, Espoo") {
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
  it("asks for the position only when tapped, rounds per purpose, and shows the neighbourhood name", async () => {
    const app = await renderApp({ geolocation: { coordinates: VALLIKALLIO_RAW }, timeZone: "Europe/Mariehamn" });
    expect(app.geolocation.requests).toBe(0);

    await addCurrentLocation(app);

    expect(app.geolocation.requests).toBe(1);
    expect(app.apiCallsTo("/api/reverse")).toEqual(["/api/reverse?lat=60.226&lon=24.816&lang=en"]);
    expect(app.apiCallsTo("/api/sources")).toHaveLength(1);
    expect(app.apiCallsTo("/api/sources")[0]).toContain("country=FI");
    expect(screen.getByText("FMI · Official · Finland")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Current location, Vallikallio, Espoo" })).toBeTruthy();
    const credit = screen.getByRole("link", { name: "© OpenStreetMap contributors" });
    expect(credit.getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");

    const forecastUrl = new URL(app.apiCallsTo("/api/forecast")[0]!, "http://vindy.test");
    expect(forecastUrl.searchParams.get("lat")).toBe("60.2261");
    expect(forecastUrl.searchParams.get("lon")).toBe("24.8164");
    expect(forecastUrl.searchParams.get("tz")).toBe("Europe/Mariehamn");

    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/warnings")).toContain(
        "/api/warnings?country=FI&lat=60.22613&lon=24.81636&lang=en",
      ),
    );

    const places = await storedPlaces(app);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      name: "Vallikallio, Espoo",
      country: "FI",
      coordinates: VALLIKALLIO,
      namedAt: { lat: 60.226, lon: 24.816 },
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
    await screen.findByRole("heading", { level: 1, name: "City Centre, Helsinki" });

    const dots = within(screen.getByRole("navigation", { name: "Places" })).getAllByRole("button");
    expect(dots.map((dot) => dot.getAttribute("aria-label"))).toEqual([
      "Current location, City Centre, Helsinki",
      "Springfield",
    ]);

    app.swipeTo(SPRINGFIELD.id);
    await openSettings(app);
    const list = screen.getByRole("list", { name: "Places" });
    expect(within(list).getAllByRole("listitem")[0]!.textContent).toContain("Current location");
    expect(within(list).getAllByRole("listitem")[0]!.textContent).toContain("City Centre, Helsinki · FMI");
    expect(screen.getByRole("link", { name: "© OpenStreetMap contributors" })).toBeTruthy();

    await useMyLocation(app);
    await screen.findByRole("navigation", { name: "Places" });

    expect(
      screen.getByRole("button", { name: "Current location, City Centre, Helsinki" }).getAttribute("aria-current"),
    ).toBe("true");
    expect(app.geolocation.requests).toBe(1);
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(1);
    const places = await storedPlaces(app);
    expect(places.map((place) => place.name)).toEqual(["City Centre, Helsinki", "Springfield"]);
    expect(places.filter((place) => place.isCurrentLocation)).toHaveLength(1);
  });

  it("ignores a second tap while the first is still finding the place", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    const button = screen.getByRole("button", { name: "Use my location" });

    await act(async () => {
      button.click();
      button.click();
    });
    await screen.findByRole("heading", { level: 1, name: "City Centre, Helsinki" });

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

  it("finds the position with a precise request when the normal one times out", async () => {
    const app = await renderApp({ geolocation: { coordinates: VALLIKALLIO_RAW, preciseOnly: true } });

    await addCurrentLocation(app);

    expect(screen.getByRole("button", { name: "Current location, Vallikallio, Espoo" })).toBeTruthy();
  });

  it("says when no place is found at the position", async () => {
    const app = await renderApp({ geolocation: { coordinates: BALTIC_SEA } });

    await useMyLocation(app);

    expect((await screen.findByRole("alert")).textContent).toBe("No place found here");
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(1);
    expect(app.apiCallsTo("/api/sources")).toHaveLength(0);
    expect(await storedPlaces(app)).toHaveLength(0);
  });

  it("updates feed warnings and forecast on small movement with one read, keeping UI state and data, and renames only across 3 decimals", async () => {
    let app!: AppHarness;
    app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        fmiWarnings: THREE_WARNINGS,
        nominatim: (url) => {
          if (url.searchParams.get("lat") === "60.17") {
            app.setOffline(true);
            return FIXTURES.nominatim.helsinki;
          }
          return FIXTURES.nominatim.vallikallio;
        },
      },
    });
    await addCurrentLocation(app);
    const warnings = await screen.findByRole("region", { name: "Warnings" });
    await app.user.click(within(warnings).getByRole("button", { name: "+1 more warning" }));
    expect(within(warnings).getByRole("button", { name: "Yellow warning: Traffic weather warning" })).toBeTruthy();

    const radarCard = screen.getByRole("region", { name: "Rain radar" });
    await within(radarCard).findByRole("img", { name: /radar map/i });
    app.scrollIntoView(radarCard);
    await vi.waitFor(() => expect(app.radarMapIn(radarCard)).toBeTruthy());
    const initialMap = app.radarMapIn(radarCard)!;

    app.setOffline(true);
    app.geolocation.setting = { coordinates: VALLIKALLIO_SAME_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));
    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/warnings")).toContain(
        "/api/warnings?country=FI&lat=60.22634&lon=24.81612&lang=en",
      ),
    );
    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/forecast").some((url) => url.includes("lat=60.2263&lon=24.8161"))).toBe(true),
    );
    expect(app.apiCallsTo("/api/reverse")).toHaveLength(1);
    expect(app.geolocation.requests).toBe(2);
    expect(await screen.findByText("Couldn't refresh the forecast.")).toBeTruthy();
    expect(screen.getByLabelText("Current temperature")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Warnings" })).getByRole("button", {
        name: "Yellow warning: Traffic weather warning",
      }),
    ).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Warnings" })).queryByText(/Warnings unavailable/)).toBeNull();
    expect(initialMap.destroyed).toBe(false);

    app.setOffline(false);
    app.geolocation.setting = { coordinates: HELSINKI };
    const article = screen.getByRole("article", { name: "Vallikallio, Espoo" });
    await vi.waitFor(() => {
      expect(article.dataset.refreshing).toBeUndefined();
      expect(article.dataset.settling).toBeUndefined();
    });
    pullDown(article);

    expect(await screen.findByRole("heading", { level: 1, name: "City Centre, Helsinki" })).toBeTruthy();
    expect(await screen.findByText("Warnings unavailable · FMI")).toBeTruthy();
    expect(screen.queryByLabelText("Current temperature")).toBeNull();
    expect(app.apiCallsTo("/api/reverse")).toEqual([
      "/api/reverse?lat=60.226&lon=24.816&lang=en",
      "/api/reverse?lat=60.17&lon=24.94&lang=en",
    ]);
    expect(initialMap.destroyed).toBe(true);
    expect(app.apiCallsTo("/api/sources")).toHaveLength(1);
    const [place] = await storedPlaces(app);
    expect(place).toMatchObject({
      name: "City Centre, Helsinki",
      country: "FI",
      coordinates: HELSINKI,
      namedAt: { lat: 60.17, lon: 24.94 },
      source: "fmi",
    });
  });

  it("keeps updated warnings coordinates when renaming fails and retries the name on the next refresh", async () => {
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        nominatim: (url) =>
          editedVallikallio(url, (address) => {
            if (url.searchParams.get("lat") === "60.227") address.quarter = "Leppävaara";
          }),
      },
    });
    await addCurrentLocation(app);

    app.upstream.fail("nominatim", 1);
    await moveTo(app, VALLIKALLIO_OTHER_NAME);

    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/warnings")).toContain(
        "/api/warnings?country=FI&lat=60.22731&lon=24.81636&lang=en",
      ),
    );
    const [afterFailure] = await storedPlaces(app);
    expect(afterFailure).toMatchObject({
      name: "Vallikallio, Espoo",
      country: "FI",
      source: "fmi",
      coordinates: VALLIKALLIO_OTHER_NAME,
    });
    expect(screen.getByRole("heading", { level: 1, name: "Vallikallio, Espoo" })).toBeTruthy();
    expect(app.apiCallsTo("/api/reverse")).toEqual([
      "/api/reverse?lat=60.226&lon=24.816&lang=en",
      "/api/reverse?lat=60.227&lon=24.816&lang=en",
    ]);

    app.clock.advance(61 * MINUTE_MS);
    await bringToForeground();

    expect(await screen.findByRole("heading", { level: 1, name: "Leppävaara, Espoo" })).toBeTruthy();
    await vi.waitFor(async () => {
      expect((await storedPlaces(app))[0]).toMatchObject({
        name: "Leppävaara, Espoo",
        namedAt: { lat: 60.227, lon: 24.816 },
      });
    });
    expect(app.apiCallsTo("/api/reverse")).toEqual([
      "/api/reverse?lat=60.226&lon=24.816&lang=en",
      "/api/reverse?lat=60.227&lon=24.816&lang=en",
      "/api/reverse?lat=60.227&lon=24.816&lang=en",
    ]);
  });

  it("skips a second device read when returning from Settings after a carried-over relocation", async () => {
    const pendingReverse = createDeferred<ReturnType<typeof editedVallikallio>>();
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        nominatim: (url) => {
          if (url.searchParams.get("lat") === "60.227") return pendingReverse.promise;
          return editedVallikallio(url, () => {});
        },
      },
    });
    await addCurrentLocation(app);

    app.geolocation.setting = { coordinates: VALLIKALLIO_OTHER_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));
    await vi.waitFor(() => expect(app.apiCallsTo("/api/reverse")).toHaveLength(2));

    await openSettings(app);
    pendingReverse.resolve(
      editedVallikallio(new URL("https://nominatim.openstreetmap.org/reverse?lat=60.227&lon=24.816"), (address) => {
        address.quarter = "Leppävaara";
      }),
    );
    await vi.waitFor(async () => {
      const [place] = await storedPlaces(app);
      expect(place).toMatchObject({ name: "Leppävaara, Espoo", coordinates: VALLIKALLIO_OTHER_NAME });
    });

    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Leppävaara, Espoo" })).toBeTruthy();
    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/forecast").some((url) => url.includes("lat=60.2273&lon=24.8164"))).toBe(true),
    );
    expect(app.geolocation.requests).toBe(2);
  });

  it("preserves a source picked while a name lookup is pending", async () => {
    const pendingReverse = createDeferred<ReturnType<typeof editedVallikallio>>();
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        nominatim: (url) => {
          if (url.searchParams.get("lat") === "60.227") return pendingReverse.promise;
          return editedVallikallio(url, () => {});
        },
      },
    });
    await addCurrentLocation(app);

    app.geolocation.setting = { coordinates: VALLIKALLIO_OTHER_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));
    await vi.waitFor(() => expect(app.apiCallsTo("/api/reverse")).toHaveLength(2));

    await pickSource(app, /^MET Norway/);
    pendingReverse.resolve(
      editedVallikallio(new URL("https://nominatim.openstreetmap.org/reverse?lat=60.227&lon=24.816"), (address) => {
        address.quarter = "Leppävaara";
      }),
    );

    expect(await screen.findByRole("heading", { level: 1, name: "Leppävaara, Espoo" })).toBeTruthy();
    expect(screen.getByText("MET Norway · Official · Norway")).toBeTruthy();
    expect((await storedPlaces(app))[0]).toMatchObject({
      name: "Leppävaara, Espoo",
      source: "metno",
      sourcePicked: true,
    });
  });

  it("does not carry over forecast across a country border within the same two-decimal area", async () => {
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        nominatim: (url) =>
          editedVallikallio(url, (address) => {
            if (url.searchParams.get("lat") === "60.227") {
              address.quarter = "Haparanda";
              address.city = "Haparanda";
              address.country_code = "se";
            }
          }),
      },
    });
    await addCurrentLocation(app);

    app.upstream.fail("smhi", 2);
    app.geolocation.setting = { coordinates: VALLIKALLIO_OTHER_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Haparanda" })).toBeTruthy();
    expect(await screen.findByText("SMHI · Official · Sweden")).toBeTruthy();
    expect(await screen.findByText("Couldn't load the forecast: SMHI isn't responding.")).toBeTruthy();
    expect(screen.queryByLabelText("Current temperature")).toBeNull();
  });

  it("refreshes a stored city-only name without namedAt on the next refresh without moving", async () => {
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      stored: {
        [PLACES_KEY]: {
          version: CURRENT_VERSION,
          places: [
            {
              id: "place-current",
              name: "Espoo",
              region: "Uusimaa",
              country: "FI",
              coordinates: VALLIKALLIO,
              timeZone: "Europe/Helsinki",
              source: "fmi",
              isCurrentLocation: true,
              nameAttribution: { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
            },
          ],
          lastViewedPlaceId: "place-current",
          unitSystem: null,
          windSpeedUnit: null,
          placeNavigation: null,
          uiLanguage: null,
        },
      },
      responses: { nominatim: FIXTURES.nominatim.vallikallio },
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Vallikallio, Espoo" })).toBeTruthy();
    app.clock.advance(61 * MINUTE_MS);
    await bringToForeground();

    await vi.waitFor(async () => {
      const [place] = await storedPlaces(app);
      expect(place).toMatchObject({
        name: "Vallikallio, Espoo",
        namedAt: { lat: 60.226, lon: 24.816 },
      });
    });
  });

  it("switches an untouched place source to the new country's default source", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app, "City Centre, Helsinki");

    await moveTo(app, NEW_YORK);

    expect(await screen.findByRole("heading", { level: 1, name: "Financial District, New York" })).toBeTruthy();
    expect(await screen.findByText("NWS · Official · United States")).toBeTruthy();
    await screen.findByLabelText("Current temperature");
    expect((await storedPlaces(app))[0]).toMatchObject({
      name: "Financial District, New York",
      country: "US",
      source: "nws",
    });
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
    await addCurrentLocation(app, "City Centre, Helsinki");
    await pickSource(app, /^MET Norway/);

    await moveTo(app, NEW_YORK);

    expect(await screen.findByRole("heading", { level: 1, name: "Financial District, New York" })).toBeTruthy();
    expect(screen.getByText("MET Norway · Official · Norway")).toBeTruthy();
    expect((await storedPlaces(app))[0]).toMatchObject({ country: "US", source: "metno", sourcePicked: true });
  });

  it("falls back to the new default when a picked place source doesn't cover the new position", async () => {
    const app = await renderApp({ geolocation: { coordinates: HELSINKI } });
    await addCurrentLocation(app, "City Centre, Helsinki");
    await pickSource(app, /^SMHI/);

    await moveTo(app, NEW_YORK);

    expect(await screen.findByRole("heading", { level: 1, name: "Financial District, New York" })).toBeTruthy();
    expect(await screen.findByText("NWS · Official · United States")).toBeTruthy();
    const [place] = await storedPlaces(app);
    expect(place).toMatchObject({ country: "US", source: "nws" });
    expect(place!.sourcePicked).toBeUndefined();
  });
});

describe("current location recovery and expiry", () => {
  it("expires the skipped relocation read after five minutes", async () => {
    const pendingReverse = createDeferred<ReturnType<typeof editedVallikallio>>();
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        nominatim: (url) => {
          if (url.searchParams.get("lat") === "60.227") return pendingReverse.promise;
          return editedVallikallio(url, () => {});
        },
      },
    });
    await addCurrentLocation(app);

    app.geolocation.setting = { coordinates: VALLIKALLIO_OTHER_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));
    await vi.waitFor(() => expect(app.apiCallsTo("/api/reverse")).toHaveLength(2));

    await openSettings(app);
    pendingReverse.resolve(
      editedVallikallio(new URL("https://nominatim.openstreetmap.org/reverse?lat=60.227&lon=24.816"), (address) => {
        address.quarter = "Leppävaara";
      }),
    );
    await vi.waitFor(async () => {
      expect((await storedPlaces(app))[0]).toMatchObject({
        name: "Leppävaara, Espoo",
        coordinates: VALLIKALLIO_OTHER_NAME,
      });
    });

    app.clock.advance(6 * MINUTE_MS);
    await app.user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Leppävaara, Espoo" })).toBeTruthy();
    await vi.waitFor(() => expect(app.geolocation.requests).toBe(3));
  });

  it("persists a carried-over forecast as usable offline and refreshes it after restart", async () => {
    const app = await renderApp({ geolocation: { coordinates: VALLIKALLIO_RAW } });
    await addCurrentLocation(app);

    app.setOffline(true);
    app.geolocation.setting = { coordinates: VALLIKALLIO_SAME_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));
    expect(await screen.findByText("Couldn't refresh the forecast.")).toBeTruthy();

    await app.remount();
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
    const callsBeforeOnline = app.apiCallsTo("/api/forecast").filter((url) => url.includes("lat=60.2263&lon=24.8161")).length;

    app.setOffline(false);
    await app.remount();
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/forecast").filter((url) => url.includes("lat=60.2263&lon=24.8161")).length).toBeGreaterThan(
        callsBeforeOnline,
      ),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("consumes the relocation guard on an uncached move so a pull-to-refresh two minutes later reads again", async () => {
    const app = await renderApp({ geolocation: { coordinates: VALLIKALLIO_RAW } });
    await addCurrentLocation(app);

    await moveTo(app, HELSINKI);
    expect(await screen.findByRole("heading", { level: 1, name: "City Centre, Helsinki" })).toBeTruthy();
    await screen.findByLabelText("Current temperature");
    expect(app.geolocation.requests).toBe(2);

    app.clock.advance(2 * MINUTE_MS);
    pullDown(screen.getByRole("article", { name: "City Centre, Helsinki" }));
    await vi.waitFor(() => expect(app.geolocation.requests).toBe(3));
  });

  it("keeps the whole old place when renaming fails outside the last verified two-decimal area", async () => {
    const OUTSIDE_AREA: Coordinates = { lat: 60.24123, lon: 24.81636 };
    const app = await renderApp({ geolocation: { coordinates: VALLIKALLIO_RAW } });
    await addCurrentLocation(app);

    app.upstream.fail("nominatim", 1);
    await moveTo(app, OUTSIDE_AREA);

    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/reverse")).toEqual([
        "/api/reverse?lat=60.226&lon=24.816&lang=en",
        "/api/reverse?lat=60.241&lon=24.816&lang=en",
      ]),
    );
    expect((await storedPlaces(app))[0]).toMatchObject({
      name: "Vallikallio, Espoo",
      country: "FI",
      coordinates: VALLIKALLIO,
      namedAt: { lat: 60.226, lon: 24.816 },
    });
    expect(app.apiCallsTo("/api/warnings").some((url) => url.includes("60.24123"))).toBe(false);
  });

  it("clears namedAt when the UI language changes during a same-country lookup so the new point is renamed in that language", async () => {
    const pendingReverse = createDeferred<ReturnType<typeof editedVallikallio>>();
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      responses: {
        nominatim: (url) => {
          const lat = url.searchParams.get("lat");
          const acceptLanguage = url.searchParams.get("accept-language");
          if (lat === "60.227" && acceptLanguage === "en") return pendingReverse.promise;
          return editedVallikallio(url, (address) => {
            if (lat === "60.227" && acceptLanguage === "sv,en") address.quarter = "Alberga";
          });
        },
      },
    });
    await addCurrentLocation(app);

    app.geolocation.setting = { coordinates: VALLIKALLIO_OTHER_NAME };
    pullDown(screen.getByRole("article", { name: "Vallikallio, Espoo" }));
    await vi.waitFor(() => expect(app.apiCallsTo("/api/reverse")).toContain("/api/reverse?lat=60.227&lon=24.816&lang=en"));

    await act(async () => {
      await applyUiLanguage("sv");
    });
    pendingReverse.resolve(
      editedVallikallio(new URL("https://nominatim.openstreetmap.org/reverse?lat=60.227&lon=24.816"), (address) => {
        address.quarter = "Leppävaara";
      }),
    );

    expect(await screen.findByRole("heading", { level: 1, name: "Alberga, Espoo" })).toBeTruthy();
    await vi.waitFor(async () => {
      const [place] = await storedPlaces(app);
      expect(place?.namedAt).toBeUndefined();
      expect(place?.name).toBe("Leppävaara, Espoo");
    });
    expect(app.apiCallsTo("/api/reverse")).toContain("/api/reverse?lat=60.227&lon=24.816&lang=sv");
  });

  it("ignores one fetch when relocating to a key that already holds expired data from a saved place", async () => {
    const SAVED_HELSINKI: Place = {
      id: "place-helsinki",
      name: "Helsinki",
      country: "FI",
      coordinates: HELSINKI,
      timeZone: "Europe/Helsinki",
      source: "fmi",
      openMeteoId: "658225",
    };
    const app = await renderApp({
      geolocation: { coordinates: VALLIKALLIO_RAW },
      stored: {
        [PLACES_KEY]: {
          version: CURRENT_VERSION,
          places: [SAVED_HELSINKI],
          lastViewedPlaceId: SAVED_HELSINKI.id,
          unitSystem: null,
          windSpeedUnit: null,
          placeNavigation: null,
          uiLanguage: null,
        },
      },
    });
    await screen.findByLabelText("Current temperature");

    await openSettings(app);
    await useMyLocation(app);
    const currentArticle = await screen.findByRole("article", { name: "Vallikallio, Espoo" });
    await within(currentArticle).findByLabelText("Current temperature");

    await moveTo(app, HELSINKI);
    await screen.findByRole("heading", { level: 1, name: "City Centre, Helsinki" });
    await vi.waitFor(() =>
      expect(app.apiCallsTo("/api/forecast").filter((url) => url.includes("lat=60.1704&lon=24.9403")).length).toBeGreaterThanOrEqual(2),
    );
    expect(app.geolocation.requests).toBe(2);
  });
});
