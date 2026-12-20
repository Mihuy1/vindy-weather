import { roundCoordinates, type Attribution, type Coordinates, type SourceId } from "@vindy/core";
import type { UnitSystem, WindSpeedUnit } from "../format.ts";
import { UI_LANGUAGES, type UiLanguage } from "../i18n/index.ts";
import type { KeyValueStorage } from "./storage.ts";
import { createId as newId } from "./createId.ts";

export const PLACES_KEY = "places";
export const CURRENT_VERSION = 4;

export type PlaceNavigation = "tabs" | "sidebar";

export interface Place {
  id: string;
  name: string;
  region?: string;
  country: string;
  countryName?: string;
  coordinates: Coordinates;
  timeZone: string;
  source: SourceId;
  openMeteoId?: string;
  isCurrentLocation?: boolean;
  sourcePicked?: boolean;
  nameAttribution?: Attribution;
}

export type NewPlace = Omit<Place, "id">;

export interface PlacesState {
  places: readonly Place[];
  lastViewedPlaceId: string | null;
  unitSystem: UnitSystem | null;
  windSpeedUnit: WindSpeedUnit | null;
  placeNavigation: PlaceNavigation | null;
  uiLanguage: UiLanguage | null;
}

export interface StoredPlacesV1 {
  version: 1;
  places: readonly Place[];
  lastViewedPlaceId: string | null;
}

export interface StoredPlacesV2 extends Omit<PlacesState, "placeNavigation" | "uiLanguage"> {
  version: 2;
}

export interface StoredPlacesV3 extends Omit<PlacesState, "uiLanguage"> {
  version: 3;
}

export interface StoredPlacesV4 extends PlacesState {
  version: 4;
}

export type StoredPlaces = StoredPlacesV4;

export const EMPTY_STATE: PlacesState = {
  places: [],
  lastViewedPlaceId: null,
  unitSystem: null,
  windSpeedUnit: null,
  placeNavigation: null,
  uiLanguage: null,
};

type Migration = (stored: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: (stored) => ({
    ...stored,
    version: 2,
    unitSystem: null,
    windSpeedUnit: null,
  }),
  2: (stored) => ({
    ...stored,
    version: 3,
    placeNavigation: null,
  }),
  3: (stored) => ({
    ...stored,
    version: 4,
    uiLanguage: null,
  }),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnitSystem(value: unknown): value is UnitSystem {
  return value === "metric" || value === "imperial";
}

function isWindSpeedUnit(value: unknown): value is WindSpeedUnit {
  return value === "m/s" || value === "km/h" || value === "mph";
}

function isPlaceNavigation(value: unknown): value is PlaceNavigation {
  return value === "tabs" || value === "sidebar";
}

function isUiLanguage(value: unknown): value is UiLanguage {
  return typeof value === "string" && (UI_LANGUAGES as readonly string[]).includes(value);
}

function sameCoordinates(a: Coordinates, b: Coordinates): boolean {
  return a.lat === b.lat && a.lon === b.lon;
}

function isValidCoordinates({ lat, lon }: Coordinates): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lon) && lon >= -180 && lon <= 180;
}

function pinCurrentLocationFirst(places: readonly Place[]): Place[] {
  const current = places.find((place) => place.isCurrentLocation);
  if (!current) return [...places];
  return [current, ...places.filter((place) => !place.isCurrentLocation)];
}

export function migrate(stored: unknown): PlacesState {
  if (!isRecord(stored) || typeof stored.version !== "number") return EMPTY_STATE;
  let current = stored;
  let version = stored.version;
  if (version > CURRENT_VERSION) return EMPTY_STATE;
  while (version < CURRENT_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return EMPTY_STATE;
    current = step(current);
    version += 1;
  }
  const places = Array.isArray(current.places) ? pinCurrentLocationFirst(current.places as Place[]) : [];
  const lastViewed = typeof current.lastViewedPlaceId === "string" ? current.lastViewedPlaceId : null;
  return {
    places,
    lastViewedPlaceId: places.some((place) => place.id === lastViewed) ? lastViewed : null,
    unitSystem: isUnitSystem(current.unitSystem) ? current.unitSystem : null,
    windSpeedUnit: isWindSpeedUnit(current.windSpeedUnit) ? current.windSpeedUnit : null,
    placeNavigation: isPlaceNavigation(current.placeNavigation) ? current.placeNavigation : null,
    uiLanguage: isUiLanguage(current.uiLanguage) ? current.uiLanguage : null,
  };
}

export interface PlacesStore {
  getSnapshot(): PlacesState;
  subscribe(listener: () => void): () => void;
  addPlace(place: NewPlace): Place;
  findByOpenMeteoId(openMeteoId: string): Place | undefined;
  openPlace(id: string): void;
  setPlaceSource(id: string, source: SourceId): void;
  updatePlace(id: string, place: NewPlace): void;
  upgradePlaceCoordinates(id: string, openMeteoId: string, coordinates: Coordinates): void;
  currentLocation(): Place | undefined;
  removePlace(id: string): Place | undefined;
  setUnitSystem(unitSystem: UnitSystem): void;
  setWindSpeedUnit(windSpeedUnit: WindSpeedUnit | null): void;
  setPlaceNavigation(placeNavigation: PlaceNavigation): void;
  setUiLanguage(uiLanguage: UiLanguage | null): void;
  movePlace(id: string, toIndex: number): void;
  whenSaved(): Promise<void>;
}

export interface PlacesStoreOptions {
  createId?: () => string;
  onSaveError?: (error: unknown) => void;
}

export async function loadPlacesStore(
  storage: KeyValueStorage,
  { createId = newId, onSaveError = console.error }: PlacesStoreOptions = {},
): Promise<PlacesStore> {
  let state = migrate(await storage.get(PLACES_KEY).catch(() => undefined));
  const listeners = new Set<() => void>();
  let saving: Promise<void> = Promise.resolve();

  function update(next: PlacesState) {
    state = next;
    const stored: StoredPlaces = { version: CURRENT_VERSION, ...next };
    saving = saving.then(() => storage.set(PLACES_KEY, stored)).catch(onSaveError);
    for (const listener of listeners) listener();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    findByOpenMeteoId: (openMeteoId) => state.places.find((place) => place.openMeteoId === openMeteoId),
    addPlace(newPlace) {
      if (newPlace.openMeteoId !== undefined) {
        const existing = state.places.find((place) => place.openMeteoId === newPlace.openMeteoId);
        if (existing) {
          if (state.lastViewedPlaceId !== existing.id) update({ ...state, lastViewedPlaceId: existing.id });
          return existing;
        }
      }
      if (newPlace.isCurrentLocation) {
        const existing = state.places.find((place) => place.isCurrentLocation);
        if (existing) {
          if (state.lastViewedPlaceId !== existing.id) update({ ...state, lastViewedPlaceId: existing.id });
          return existing;
        }
      }
      const place: Place = { id: createId(), ...newPlace };
      const places = place.isCurrentLocation ? [place, ...state.places] : [...state.places, place];
      update({ ...state, places, lastViewedPlaceId: place.id });
      return place;
    },
    openPlace(id) {
      if (state.lastViewedPlaceId === id || !state.places.some((place) => place.id === id)) return;
      update({ ...state, lastViewedPlaceId: id });
    },
    setPlaceSource(id, source) {
      const index = state.places.findIndex((place) => place.id === id);
      if (index === -1 || state.places[index]!.source === source) return;
      const places = [...state.places];
      places[index] = { ...places[index]!, source, sourcePicked: true };
      update({ ...state, places });
    },
    updatePlace(id, place) {
      const index = state.places.findIndex((entry) => entry.id === id);
      if (index === -1) return;
      const places = [...state.places];
      places[index] = { ...place, id };
      update({ ...state, places });
    },
    upgradePlaceCoordinates(id, openMeteoId, coordinates) {
      if (!isValidCoordinates(coordinates)) return;
      const index = state.places.findIndex((entry) => entry.id === id);
      if (index === -1) return;
      const current = state.places[index]!;
      if (current.isCurrentLocation || current.openMeteoId !== openMeteoId) return;
      if (!sameCoordinates(current.coordinates, roundCoordinates(current.coordinates))) return;
      if (!sameCoordinates(roundCoordinates(coordinates), current.coordinates)) return;
      if (sameCoordinates(coordinates, current.coordinates)) return;
      const places = [...state.places];
      places[index] = { ...current, coordinates: { lat: coordinates.lat, lon: coordinates.lon } };
      update({ ...state, places });
    },
    currentLocation: () => state.places.find((place) => place.isCurrentLocation),
    removePlace(id) {
      const index = state.places.findIndex((place) => place.id === id);
      if (index === -1) return undefined;
      const removed = state.places[index]!;
      const places = state.places.filter((place) => place.id !== id);
      let lastViewedPlaceId = state.lastViewedPlaceId;
      if (lastViewedPlaceId === id) {
        const fallback = places[Math.min(index, places.length - 1)];
        lastViewedPlaceId = fallback ? fallback.id : null;
      }
      update({ ...state, places, lastViewedPlaceId });
      return removed;
    },
    setUnitSystem(unitSystem) {
      if (state.unitSystem === unitSystem) return;
      update({ ...state, unitSystem });
    },
    setWindSpeedUnit(windSpeedUnit) {
      if (state.windSpeedUnit === windSpeedUnit) return;
      update({ ...state, windSpeedUnit });
    },
    setPlaceNavigation(placeNavigation) {
      if (state.placeNavigation === placeNavigation) return;
      update({ ...state, placeNavigation });
    },
    setUiLanguage(uiLanguage) {
      if (state.uiLanguage === uiLanguage) return;
      update({ ...state, uiLanguage });
    },
    movePlace(id, toIndex) {
      const fromIndex = state.places.findIndex((place) => place.id === id);
      if (fromIndex === -1 || state.places[fromIndex]!.isCurrentLocation) return;
      const firstSavedIndex = state.places[0]?.isCurrentLocation ? 1 : 0;
      const targetIndex = Math.max(firstSavedIndex, Math.min(state.places.length - 1, toIndex));
      if (targetIndex === fromIndex) return;
      const places = [...state.places];
      const [moved] = places.splice(fromIndex, 1);
      places.splice(targetIndex, 0, moved!);
      update({ ...state, places });
    },
    whenSaved: () => saving,
  };
}
