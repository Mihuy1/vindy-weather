import { describe, expect, it } from "vitest";
import { createIdbStorage, type KeyValueStorage } from "./storage.ts";
import { CURRENT_VERSION, EMPTY_STATE, loadPlacesStore, migrate, PLACES_KEY, type NewPlace } from "./places.ts";

const helsinki: NewPlace = {
  name: "Helsinki",
  region: "Uusimaa",
  country: "FI",
  coordinates: { lat: 60.1695, lon: 24.9355 },
  timeZone: "Europe/Helsinki",
  source: "fmi",
  openMeteoId: "658225",
};

const oslo: NewPlace = {
  name: "Oslo",
  country: "NO",
  coordinates: { lat: 59.9127, lon: 10.7461 },
  timeZone: "Europe/Oslo",
  source: "metno",
  openMeteoId: "3143244",
};

function ids() {
  let next = 0;
  return () => `place-${++next}`;
}

describe("places store", () => {
  it("starts empty when nothing is stored", async () => {
    const store = await loadPlacesStore(createIdbStorage());
    expect(store.getSnapshot()).toEqual(EMPTY_STATE);
  });

  it("returns the same snapshot until something changes", async () => {
    const store = await loadPlacesStore(createIdbStorage(), { createId: ids() });
    const before = store.getSnapshot();
    expect(store.getSnapshot()).toBe(before);

    let notified = 0;
    store.subscribe(() => notified++);
    store.addPlace(helsinki);

    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(store.getSnapshot()).toBe(after);
    expect(notified).toBe(1);
  });

  it("opens an already saved place instead of adding a copy", async () => {
    const store = await loadPlacesStore(createIdbStorage(), { createId: ids() });
    const first = store.addPlace(helsinki);
    store.addPlace(oslo);

    const again = store.addPlace({ ...helsinki, source: "smhi" });

    expect(again).toBe(first);
    expect(store.getSnapshot().places.map((place) => place.name)).toEqual(["Helsinki", "Oslo"]);
    expect(store.getSnapshot().lastViewedPlaceId).toBe(first.id);
  });

  it("saves to IndexedDB with the version and loads it back", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });
    store.addPlace(helsinki);
    await store.whenSaved();

    expect(await storage.get(PLACES_KEY)).toEqual({
      version: CURRENT_VERSION,
      places: [{ id: "place-1", ...helsinki }],
      lastViewedPlaceId: "place-1",
      unitSystem: null,
      windSpeedUnit: null,
      placeNavigation: null,
      uiLanguage: null,
    });
    const reloaded = await loadPlacesStore(createIdbStorage());
    expect(reloaded.getSnapshot().places).toEqual([{ id: "place-1", ...helsinki }]);
  });

  it("stores place navigation and persists it", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });

    expect(store.getSnapshot().placeNavigation).toBeNull();
    store.setPlaceNavigation("sidebar");
    expect(store.getSnapshot().placeNavigation).toBe("sidebar");
    await store.whenSaved();

    const reloaded = await loadPlacesStore(storage);
    expect(reloaded.getSnapshot().placeNavigation).toBe("sidebar");
  });

  it("stores UI language and persists it", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });

    expect(store.getSnapshot().uiLanguage).toBeNull();
    store.setUiLanguage("sv");
    expect(store.getSnapshot().uiLanguage).toBe("sv");
    await store.whenSaved();

    const reloaded = await loadPlacesStore(storage);
    expect(reloaded.getSnapshot().uiLanguage).toBe("sv");

    reloaded.setUiLanguage(null);
    expect(reloaded.getSnapshot().uiLanguage).toBeNull();
    await reloaded.whenSaved();

    const cleared = await loadPlacesStore(storage);
    expect(cleared.getSnapshot().uiLanguage).toBeNull();
  });

  it("stores unit system and wind speed unit independently", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });

    store.setUnitSystem("imperial");
    expect(store.getSnapshot().unitSystem).toBe("imperial");
    expect(store.getSnapshot().windSpeedUnit).toBeNull();

    store.setWindSpeedUnit("km/h");
    expect(store.getSnapshot().windSpeedUnit).toBe("km/h");

    store.setUnitSystem("metric");
    expect(store.getSnapshot().unitSystem).toBe("metric");
    expect(store.getSnapshot().windSpeedUnit).toBe("km/h");

    store.setWindSpeedUnit(null);
    expect(store.getSnapshot().windSpeedUnit).toBeNull();
    await store.whenSaved();

    const reloaded = await loadPlacesStore(createIdbStorage());
    expect(reloaded.getSnapshot().unitSystem).toBe("metric");
    expect(reloaded.getSnapshot().windSpeedUnit).toBeNull();
  });

  it("keeps working in memory when saving fails", async () => {
    const errors: unknown[] = [];
    const failing: KeyValueStorage = {
      get: async () => undefined,
      set: async () => {
        throw new Error("quota exceeded");
      },
      del: async () => {},
    };
    const store = await loadPlacesStore(failing, { onSaveError: (error) => errors.push(error) });
    store.addPlace(helsinki);
    await store.whenSaved();

    expect(store.getSnapshot().places).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it("reorders saved places and keeps the current location pinned at the top", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });
    const current = store.addPlace({ ...helsinki, isCurrentLocation: true, openMeteoId: undefined });
    const first = store.addPlace(oslo);
    const second = store.addPlace({
      name: "Stockholm",
      country: "SE",
      coordinates: { lat: 59.3293, lon: 18.0686 },
      timeZone: "Europe/Stockholm",
      source: "smhi",
      openMeteoId: "2673730",
    });

    store.movePlace(current.id, 2);
    expect(store.getSnapshot().places.map((p) => p.id)).toEqual([current.id, first.id, second.id]);

    store.movePlace(first.id, 0);
    expect(store.getSnapshot().places.map((p) => p.id)).toEqual([current.id, first.id, second.id]);

    store.movePlace(second.id, 1);
    expect(store.getSnapshot().places.map((p) => p.id)).toEqual([current.id, second.id, first.id]);

    await store.whenSaved();
    const reloaded = await loadPlacesStore(storage);
    expect(reloaded.getSnapshot().places.map((p) => p.id)).toEqual([current.id, second.id, first.id]);
  });

  it("updates a place's source and persists it", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });
    const first = store.addPlace(helsinki);
    const before = store.getSnapshot();

    store.setPlaceSource(first.id, "fmi");
    expect(store.getSnapshot()).toBe(before);

    store.setPlaceSource(first.id, "smhi");
    expect(store.getSnapshot().places[0]!.source).toBe("smhi");

    await store.whenSaved();
    const reloaded = await loadPlacesStore(storage);
    expect(reloaded.getSnapshot().places[0]!.source).toBe("smhi");
  });

  it("keeps a single current location and opens it instead of adding another", async () => {
    const store = await loadPlacesStore(createIdbStorage(), { createId: ids() });
    const saved = store.addPlace(oslo);
    const current = store.addPlace({ ...helsinki, isCurrentLocation: true, openMeteoId: undefined });
    store.openPlace(saved.id);

    const again = store.addPlace({ ...oslo, name: "Somewhere", isCurrentLocation: true, openMeteoId: undefined });

    expect(again).toBe(current);
    expect(store.currentLocation()).toBe(current);
    expect(store.getSnapshot().places.map((place) => place.id)).toEqual([current.id, saved.id]);
    expect(store.getSnapshot().lastViewedPlaceId).toBe(current.id);
  });

  it("marks a place source as picked and replaces a place in its position", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });
    const current = store.addPlace({ ...helsinki, isCurrentLocation: true, openMeteoId: undefined });
    const saved = store.addPlace(oslo);

    store.setPlaceSource(current.id, "metno");
    expect(store.currentLocation()).toMatchObject({ source: "metno", sourcePicked: true });

    store.updatePlace(current.id, { ...oslo, name: "Moved", isCurrentLocation: true, openMeteoId: undefined });
    await store.whenSaved();

    const reloaded = await loadPlacesStore(storage);
    expect(reloaded.getSnapshot().places.map((place) => [place.id, place.name])).toEqual([
      [current.id, "Moved"],
      [saved.id, "Oslo"],
    ]);
    expect(reloaded.currentLocation()?.sourcePicked).toBeUndefined();
  });

  it("removes a place and updates lastViewedPlaceId", async () => {
    const storage = createIdbStorage();
    const store = await loadPlacesStore(storage, { createId: ids() });
    const first = store.addPlace(helsinki);
    const second = store.addPlace(oslo);

    expect(store.getSnapshot().lastViewedPlaceId).toBe(second.id);
    const removed = store.removePlace(second.id);
    expect(removed).toEqual(second);
    expect(store.getSnapshot().places).toEqual([first]);
    expect(store.getSnapshot().lastViewedPlaceId).toBe(first.id);

    expect(store.removePlace("missing")).toBeUndefined();
    expect(store.removePlace(first.id)).toEqual(first);
    expect(store.getSnapshot().places).toEqual([]);
    expect(store.getSnapshot().lastViewedPlaceId).toBeNull();

    await store.whenSaved();
    const reloaded = await loadPlacesStore(storage);
    expect(reloaded.getSnapshot().places).toEqual([]);
    expect(reloaded.getSnapshot().lastViewedPlaceId).toBeNull();
  });
});

describe("migrate", () => {
  it("reads version 4 as is", () => {
    const place = { id: "a", ...helsinki };
    expect(
      migrate({
        version: 4,
        places: [place],
        lastViewedPlaceId: "a",
        unitSystem: "imperial",
        windSpeedUnit: "km/h",
        placeNavigation: "sidebar",
        uiLanguage: "sv",
      }),
    ).toEqual({
      places: [place],
      lastViewedPlaceId: "a",
      unitSystem: "imperial",
      windSpeedUnit: "km/h",
      placeNavigation: "sidebar",
      uiLanguage: "sv",
    });
  });

  it("migrates version 3 by defaulting UI language to unset while keeping places and settings", () => {
    const place = { id: "a", ...helsinki };
    expect(
      migrate({
        version: 3,
        places: [place],
        lastViewedPlaceId: "a",
        unitSystem: "imperial",
        windSpeedUnit: "km/h",
        placeNavigation: "sidebar",
      }),
    ).toEqual({
      places: [place],
      lastViewedPlaceId: "a",
      unitSystem: "imperial",
      windSpeedUnit: "km/h",
      placeNavigation: "sidebar",
      uiLanguage: null,
    });
  });

  it("migrates version 2 by defaulting place navigation and UI language to unset while keeping places and settings", () => {
    const place = { id: "a", ...helsinki };
    expect(
      migrate({
        version: 2,
        places: [place],
        lastViewedPlaceId: "a",
        unitSystem: "imperial",
        windSpeedUnit: "km/h",
      }),
    ).toEqual({
      places: [place],
      lastViewedPlaceId: "a",
      unitSystem: "imperial",
      windSpeedUnit: "km/h",
      placeNavigation: null,
      uiLanguage: null,
    });
  });

  it("migrates version 1 by defaulting unit settings, place navigation and UI language to unset", () => {
    const place = { id: "a", ...helsinki };
    expect(migrate({ version: 1, places: [place], lastViewedPlaceId: "a" })).toEqual({
      places: [place],
      lastViewedPlaceId: "a",
      unitSystem: null,
      windSpeedUnit: null,
      placeNavigation: null,
      uiLanguage: null,
    });
  });

  it("drops a last viewed place that no longer exists", () => {
    expect(migrate({ version: 4, places: [], lastViewedPlaceId: "gone" }).lastViewedPlaceId).toBeNull();
  });

  it("runs the migration for each older version in order", () => {
    const steps: number[] = [];
    const migrations = {
      0: (stored: Record<string, unknown>) => {
        steps.push(0);
        return { ...stored, places: (stored.list as unknown[]) ?? [], version: 1 };
      },
      1: (stored: Record<string, unknown>) => {
        steps.push(1);
        return { ...stored, unitSystem: null, windSpeedUnit: null, version: 2 };
      },
      2: (stored: Record<string, unknown>) => {
        steps.push(2);
        return { ...stored, placeNavigation: null, version: 3 };
      },
      3: (stored: Record<string, unknown>) => {
        steps.push(3);
        return { ...stored, uiLanguage: null, version: 4 };
      },
    };
    const place = { id: "a", ...helsinki };

    expect(migrate({ version: 0, list: [place] }, migrations)).toEqual({
      places: [place],
      lastViewedPlaceId: null,
      unitSystem: null,
      windSpeedUnit: null,
      placeNavigation: null,
      uiLanguage: null,
    });
    expect(steps).toEqual([0, 1, 2, 3]);
  });

  it("keeps only the first current location and pins it first", () => {
    const state = migrate({
      version: CURRENT_VERSION,
      places: [
        { ...oslo, id: "a" },
        { ...helsinki, id: "b", isCurrentLocation: true },
        { ...helsinki, id: "c", isCurrentLocation: true },
      ],
      lastViewedPlaceId: "c",
    });
    expect(state.places.map((place) => place.id)).toEqual(["b", "a"]);
    expect(state.lastViewedPlaceId).toBeNull();
  });

  it("starts empty for unreadable or unknown versions", () => {
    expect(migrate(undefined)).toEqual(EMPTY_STATE);
    expect(migrate("nonsense")).toEqual(EMPTY_STATE);
    expect(migrate({ version: 0, places: [] })).toEqual(EMPTY_STATE);
    expect(migrate({ version: CURRENT_VERSION + 1, places: [] })).toEqual(EMPTY_STATE);
  });
});
