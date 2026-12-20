import { hashKey, type QueryClient } from "@tanstack/react-query";
import { roundCoordinates, type Coordinates, type Forecast, type UiLanguage } from "@vindy/core";
import type { Api } from "./api.ts";
import { currentUiLanguage } from "./i18n/index.ts";
import {
  carryOverForecastQuery,
  carryOverWarningsQueries,
  forecastKey,
  forecastStaleTime,
  removeUnusedForecastQuery,
  reverseQuery,
  roundToNamingArea,
  sameArea,
  sameNamingArea,
  sourcesQuery,
} from "./query.ts";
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
const POSITION_MAX_AGE_MS = 5 * 60 * 1000;

function requestPosition(geolocation: Geolocation, options: PositionOptions): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      (position) => resolve(roundCoordinates({ lat: position.coords.latitude, lon: position.coords.longitude }, 5)),
      (error) => reject(new LocationError(error.code === PERMISSION_DENIED ? "denied" : "unavailable")),
      { maximumAge: POSITION_MAX_AGE_MS, ...options },
    );
  });
}

export async function readPosition(geolocation: Geolocation): Promise<Coordinates> {
  try {
    return await requestPosition(geolocation, { timeout: 5 * 1000 });
  } catch (error) {
    if (error instanceof LocationError && error.problem === "denied") throw error;
    return requestPosition(geolocation, { timeout: 20 * 1000, enableHighAccuracy: true });
  }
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
  now: () => Date;
  timeZone: () => string;
}

export function createCurrentLocation({
  api,
  geolocation,
  places,
  queryClient,
  now,
  timeZone,
}: CurrentLocationDeps): CurrentLocation {
  let status: CurrentLocationStatus = { accessOff: false };
  const listeners = new Set<() => void>();
  let refreshing: Promise<void> | null = null;
  let adding: Promise<Place> | null = null;
  let relocatedForecast: { id: string; hash: string; at: number } | null = null;

  function setAccessOff(accessOff: boolean) {
    if (status.accessOff === accessOff) return;
    status = { accessOff };
    for (const listener of listeners) listener();
  }

  async function name(coordinates: Coordinates, lang: UiLanguage) {
    const found = await queryClient.fetchQuery(reverseQuery(api, coordinates, lang));
    return {
      name: found.name,
      ...(found.region !== undefined && { region: found.region }),
      country: found.country,
      nameAttribution: found.attribution,
    };
  }

  function fetchSources(country: string, coordinates: Coordinates) {
    return queryClient.fetchQuery(sourcesQuery(api, country, coordinates));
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
    const lang = currentUiLanguage();
    const named = await name(coordinates, lang);
    const { defaultSource } = await fetchSources(named.country, coordinates);
    return places.addPlace({
      ...named,
      coordinates,
      timeZone: timeZone(),
      source: defaultSource,
      isCurrentLocation: true,
      ...(currentUiLanguage() === lang && { namedAt: roundToNamingArea(coordinates) }),
    });
  }

  async function relocate(): Promise<void> {
    const startPlace = places.currentLocation();
    if (!startPlace) return;
    let coordinates: Coordinates;
    try {
      coordinates = await readPosition(geolocation);
    } catch (error) {
      if (error instanceof LocationError && error.problem === "denied") setAccessOff(true);
      return;
    }
    setAccessOff(false);
    const current = places.currentLocation();
    if (!current || current.id !== startPlace.id) return;

    const needsRename = !current.namedAt || !sameNamingArea(current.namedAt, coordinates);
    let named: Awaited<ReturnType<typeof name>> | undefined;
    let lookupLang: UiLanguage | undefined;
    let covering: Awaited<ReturnType<typeof fetchSources>> | undefined;
    if (needsRename) {
      lookupLang = currentUiLanguage();
      try {
        named = await name(coordinates, lookupLang);
        if (named.country !== current.country) {
          covering = await fetchSources(named.country, coordinates);
        }
      } catch {
        named = undefined;
        covering = undefined;
      }
    }

    const latest = places.currentLocation();
    if (!latest || latest.id !== current.id) return;

    const languageChanged = lookupLang !== undefined && currentUiLanguage() !== lookupLang;
    let source = latest.source;
    let sourcePicked = latest.sourcePicked === true;
    let country = latest.country;
    let placeName = latest.name;
    let region = latest.region;
    let nameAttribution = latest.nameAttribution;
    let namedAt = latest.namedAt;

    if (named) {
      if (named.country !== latest.country && covering) {
        country = named.country;
        if (!sourcePicked || !covering.sources.some((entry) => entry.id === source)) {
          source = covering.defaultSource;
          sourcePicked = false;
        }
        placeName = named.name;
        region = named.region;
        nameAttribution = named.nameAttribution;
        namedAt = languageChanged ? undefined : roundToNamingArea(coordinates);
      } else if (named.country === latest.country) {
        placeName = named.name;
        region = named.region;
        nameAttribution = named.nameAttribution;
        namedAt = languageChanged ? undefined : roundToNamingArea(coordinates);
      }
    } else if (needsRename && !sameArea(latest.namedAt ?? latest.coordinates, coordinates)) {
      return;
    }

    const nextTimeZone = timeZone();
    const coordinatesChanged =
      latest.coordinates.lat !== coordinates.lat || latest.coordinates.lon !== coordinates.lon;
    const timeZoneChanged = latest.timeZone !== nextTimeZone;
    const namedChanged =
      namedAt?.lat !== latest.namedAt?.lat ||
      namedAt?.lon !== latest.namedAt?.lon ||
      placeName !== latest.name ||
      region !== latest.region ||
      country !== latest.country ||
      source !== latest.source ||
      sourcePicked !== (latest.sourcePicked === true);

    if (!coordinatesChanged && !timeZoneChanged && !namedChanged) return;

    const next: NewPlace = {
      name: placeName,
      ...(region !== undefined && { region }),
      country,
      ...(latest.countryName !== undefined && country === latest.country && { countryName: latest.countryName }),
      coordinates,
      timeZone: nextTimeZone,
      source,
      isCurrentLocation: true,
      ...(sourcePicked && { sourcePicked: true }),
      ...(nameAttribution !== undefined && { nameAttribution }),
      ...(namedAt !== undefined && { namedAt }),
    };

    if (country === latest.country && sameArea(latest.coordinates, coordinates)) {
      carryOverWarningsQueries(queryClient, country, latest.coordinates, coordinates);
      carryOverForecastQuery(queryClient, latest, next);
    }

    const oldForecastHash = hashKey(forecastKey(latest.source, latest.coordinates, latest.timeZone));
    const nextForecastKey = forecastKey(next.source, next.coordinates, next.timeZone);
    const nextForecastHash = hashKey(nextForecastKey);
    if (oldForecastHash !== nextForecastHash) {
      const targetQuery = queryClient.getQueryCache().find<Forecast>({ queryKey: nextForecastKey, exact: true });
      const willFetch =
        !targetQuery ||
        (targetQuery.state.fetchStatus !== "fetching" &&
          (targetQuery.state.isInvalidated || forecastStaleTime(targetQuery.state.data?.expiresAt, now()) === 0));
      if (willFetch) {
        relocatedForecast = { id: latest.id, hash: nextForecastHash, at: now().getTime() };
      }
    }

    places.updatePlace(latest.id, next);
    removeUnusedForecastQuery(queryClient, latest, places.getSnapshot().places);
  }

  function refresh(): Promise<void> {
    refreshing ??= relocate().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  places.subscribe(() => {
    if (!relocatedForecast) return;
    const place = places.currentLocation();
    if (!place || place.id !== relocatedForecast.id) {
      relocatedForecast = null;
      return;
    }
    if (hashKey(forecastKey(place.source, place.coordinates, place.timeZone)) !== relocatedForecast.hash) {
      relocatedForecast = null;
    }
  });

  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "fetch") return;
    const place = places.currentLocation();
    if (!place) return;
    const forecastHash = hashKey(forecastKey(place.source, place.coordinates, place.timeZone));
    if (event.query.queryHash !== forecastHash) return;
    if (relocatedForecast && relocatedForecast.hash === forecastHash) {
      const fresh = now().getTime() - relocatedForecast.at < POSITION_MAX_AGE_MS;
      relocatedForecast = null;
      if (fresh) return;
    }
    if (event.query.state.data === undefined) return;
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
