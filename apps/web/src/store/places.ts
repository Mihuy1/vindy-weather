import type { Coordinates, SourceId } from "@vindy/core";
import type { KeyValueStorage } from "./storage.ts";

export const PLACES_KEY = "places";
export const CURRENT_VERSION = 1;

export interface Place {
  id: string;
  name: string;
  region?: string;
  country: string;
  countryName?: string;
  coordinates: Coordinates;
  timeZone: string;
  source: SourceId;
  openMeteoId: string;
}

export type NewPlace = Omit<Place, "id">;

export interface PlacesState {
  places: readonly Place[];
  lastViewedPlaceId: string | null;
}

export interface StoredPlacesV1 extends PlacesState {
  version: 1;
}

export type StoredPlaces = StoredPlacesV1;

export const EMPTY_STATE: PlacesState = { places: [], lastViewedPlaceId: null };

type Migration = (stored: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function migrate(stored: unknown, migrations = MIGRATIONS): PlacesState {
  if (!isRecord(stored) || typeof stored.version !== "number") return EMPTY_STATE;
  let current = stored;
  let version = stored.version;
  if (version > CURRENT_VERSION) return EMPTY_STATE;
  while (version < CURRENT_VERSION) {
    const step = migrations[version];
    if (!step) return EMPTY_STATE;
    current = step(current);
    version += 1;
  }
  const places = Array.isArray(current.places) ? (current.places as Place[]) : [];
  const lastViewed = typeof current.lastViewedPlaceId === "string" ? current.lastViewedPlaceId : null;
  return {
    places,
    lastViewedPlaceId: places.some((place) => place.id === lastViewed) ? lastViewed : null,
  };
}

export interface PlacesStore {
  getSnapshot(): PlacesState;
  subscribe(listener: () => void): () => void;
  addPlace(place: NewPlace): Place;
  findByOpenMeteoId(openMeteoId: string): Place | undefined;
  openPlace(id: string): void;
  whenSaved(): Promise<void>;
}

export interface PlacesStoreOptions {
  createId?: () => string;
  onSaveError?: (error: unknown) => void;
}

export async function loadPlacesStore(
  storage: KeyValueStorage,
  { createId = () => crypto.randomUUID(), onSaveError = console.error }: PlacesStoreOptions = {},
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
      const existing = state.places.find((place) => place.openMeteoId === newPlace.openMeteoId);
      if (existing) {
        if (state.lastViewedPlaceId !== existing.id) update({ ...state, lastViewedPlaceId: existing.id });
        return existing;
      }
      const place: Place = { id: createId(), ...newPlace };
      update({ places: [...state.places, place], lastViewedPlaceId: place.id });
      return place;
    },
    openPlace(id) {
      if (state.lastViewedPlaceId === id || !state.places.some((place) => place.id === id)) return;
      update({ ...state, lastViewedPlaceId: id });
    },
    whenSaved: () => saving,
  };
}
