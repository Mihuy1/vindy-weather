import { hashKey, type QueryClient } from "@tanstack/react-query";
import type { Coordinates } from "@vindy/core";
import type { Api } from "./api.ts";
import { currentUiLanguage } from "./i18n/index.ts";
import { forecastKey, removeUnusedForecastQuery, reverseQuery, roundCoordinate, sameArea, sourcesQuery } from "./query.ts";
import type { NewPlace, Place, PlacesStore } from "./store/places.ts";

export type LocationProblem = "denied" | "unavailable";

export class LocationError extends Error {
  readonly problem: LocationProblem;

  constructor(problem: LocationProblem) {
    super(problem === "denied" ? "Location access is denied" : "The position is unavailable");
    this.name = "LocationError";
    this.problem = problem;
  }
}

const PERMISSION_DENIED = 1;

export function readPosition(geolocation: Geolocation): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      (position) =>
        resolve({ lat: roundCoordinate(position.coords.latitude), lon: roundCoordinate(position.coords.longitude) }),
      (error) => reject(new LocationError(error.code === PERMISSION_DENIED ? "denied" : "unavailable")),
      { maximumAge: 5 * 60 * 1000, timeout: 20 * 1000 },
    );
  });
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export interface CurrentLocationStatus {
  accessOff: boolean;
}

export interface CurrentLocation {
  subscribe(listener: () => void): () => void;
  getSnapshot(): CurrentLocationStatus;
  add(): Promise<Place>;
  refresh(): Promise<void>;
}

export interface CurrentLocationDeps {
  api: Api;
  geolocation: Geolocation;
  places: PlacesStore;
  queryClient: QueryClient;
  timeZone: () => string;
}

export function createCurrentLocation({
  api,
  geolocation,
  places,
  queryClient,
  timeZone,
}: CurrentLocationDeps): CurrentLocation {
  let status: CurrentLocationStatus = { accessOff: false };
  const listeners = new Set<() => void>();
  let refreshing: Promise<void> | null = null;
  let adding: Promise<Place> | null = null;

  function setAccessOff(accessOff: boolean) {
    if (status.accessOff === accessOff) return;
    status = { accessOff };
    for (const listener of listeners) listener();
  }

  async function name(coordinates: Coordinates) {
    const found = await queryClient.fetchQuery(reverseQuery(api, coordinates, currentUiLanguage()));
    return {
      name: found.name,
      ...(found.region !== undefined && { region: found.region }),
      country: found.country,
      nameAttribution: found.attribution,
    };
  }

  function add(): Promise<Place> {
    adding ??= addOnce().finally(() => {
      adding = null;
    });
    return adding;
  }

  async function addOnce(): Promise<Place> {
    const existing = places.currentLocation();
    if (existing) {
      places.openPlace(existing.id);
      return existing;
    }
    const coordinates = await readPosition(geolocation);
    setAccessOff(false);
    const named = await name(coordinates);
    const { defaultSource } = await queryClient.fetchQuery(sourcesQuery(api, named.country, coordinates));
    return places.addPlace({
      ...named,
      coordinates,
      timeZone: timeZone(),
      source: defaultSource,
      isCurrentLocation: true,
    });
  }

  async function relocate(): Promise<void> {
    if (!places.currentLocation()) return;
    let coordinates: Coordinates;
    try {
      coordinates = await readPosition(geolocation);
    } catch (error) {
      if (error instanceof LocationError && error.problem === "denied") setAccessOff(true);
      return;
    }
    setAccessOff(false);
    const place = places.currentLocation();
    if (!place || sameArea(place.coordinates, coordinates)) return;

    let named: Awaited<ReturnType<typeof name>>;
    let source = place.source;
    let sourcePicked = place.sourcePicked === true;
    try {
      named = await name(coordinates);
      if (named.country !== place.country) {
        const covering = await queryClient.fetchQuery(sourcesQuery(api, named.country, coordinates));
        if (!sourcePicked || !covering.sources.some((entry) => entry.id === source)) {
          source = covering.defaultSource;
          sourcePicked = false;
        }
      }
    } catch {
      return;
    }

    if (places.currentLocation()?.id !== place.id) return;
    const next: NewPlace = {
      ...named,
      coordinates,
      timeZone: timeZone(),
      source,
      isCurrentLocation: true,
      ...(sourcePicked && { sourcePicked: true }),
    };
    places.updatePlace(place.id, next);
    removeUnusedForecastQuery(queryClient, place, places.getSnapshot().places);
  }

  function refresh(): Promise<void> {
    refreshing ??= relocate().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "fetch") return;
    if (event.query.state.data === undefined) return;
    const place = places.currentLocation();
    if (!place) return;
    if (event.query.queryHash !== hashKey(forecastKey(place.source, place.coordinates, place.timeZone))) return;
    void refresh();
  });

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => status,
    add,
    refresh,
  };
}
