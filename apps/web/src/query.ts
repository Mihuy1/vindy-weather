import { hashKey, QueryClient, queryOptions, type Query, type QueryKey, keepPreviousData } from "@tanstack/react-query";
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";
import type { RadarResponse, WarningsResponse } from "@vindy/api";
import {
  radarSource,
  roundCoordinates,
  warningsKind,
  warningsSource,
  WARNINGS_MAX_AGE,
  type Coordinates,
  type Forecast,
  type SourceId,
  type UiLanguage,
} from "@vindy/core";
import { apiError, type Api } from "./api.ts";
import { UI_LANGUAGES } from "./i18n/index.ts";
import type { KeyValueStorage } from "./store/storage.ts";

export const QUERY_CACHE_KEY = "query-cache";
export const FORECAST_CACHE_VERSION = "1";
export const FORECAST_GC_TIME_MS = 14 * 24 * 60 * 60 * 1000;
export const MIN_SEARCH_LENGTH = 2;

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  client.setQueryDefaults(["forecast"], { gcTime: FORECAST_GC_TIME_MS });
  return client;
}

function normalizePersistedClient(client: PersistedClient): PersistedClient {
  return {
    ...client,
    clientState: {
      ...client.clientState,
      queries: client.clientState.queries.map((query) =>
        query.queryKey[0] === "forecast" && query.state.data !== undefined && query.state.status !== "success"
          ? {
              ...query,
              state: {
                ...query.state,
                status: "success",
                error: null,
                errorUpdateCount: 0,
                errorUpdatedAt: 0,
                fetchFailureCount: 0,
                fetchFailureReason: null,
                fetchStatus: "idle",
                isInvalidated: false,
              },
            }
          : query,
      ),
    },
  };
}

export function createQueryPersister(storage: KeyValueStorage): Persister {
  return {
    persistClient: (client) => storage.set(QUERY_CACHE_KEY, normalizePersistedClient(client)),
    restoreClient: async () => (await storage.get(QUERY_CACHE_KEY)) as PersistedClient | undefined,
    removeClient: () => storage.del(QUERY_CACHE_KEY),
  };
}

export function isPersistedQuery(query: Pick<Query, "queryKey" | "state">): boolean {
  return query.queryKey[0] === "forecast" && query.state.data !== undefined;
}

export function roundCoordinate(value: number): number {
  return Math.round(value * 10_000) / 10_000 + 0;
}

export function forecastKey(source: SourceId, coordinates: Coordinates, timeZone: string) {
  return ["forecast", source, roundCoordinate(coordinates.lat), roundCoordinate(coordinates.lon), timeZone] as const;
}

export function sameForecastKey(a: ForecastTarget, b: ForecastTarget): boolean {
  const keyA = forecastKey(a.source, a.coordinates, a.timeZone);
  const keyB = forecastKey(b.source, b.coordinates, b.timeZone);
  return keyA[1] === keyB[1] && keyA[2] === keyB[2] && keyA[3] === keyB[3] && keyA[4] === keyB[4];
}

function carryOverQuery(queryClient: QueryClient, oldKey: QueryKey, newKey: QueryKey): boolean {
  if (hashKey(oldKey) === hashKey(newKey)) return false;
  const oldQuery = queryClient.getQueryCache().find({ queryKey: oldKey, exact: true });
  if (!oldQuery || oldQuery.state.data === undefined) return false;
  if (queryClient.getQueryData(newKey) !== undefined) return false;
  queryClient.setQueryData(newKey, oldQuery.state.data, { updatedAt: oldQuery.state.dataUpdatedAt });
  void queryClient.invalidateQueries({ queryKey: newKey, exact: true, refetchType: "none" });
  return true;
}

export function carryOverForecastQuery(
  queryClient: QueryClient,
  from: ForecastTarget,
  to: ForecastTarget,
): boolean {
  return carryOverQuery(
    queryClient,
    forecastKey(from.source, from.coordinates, from.timeZone),
    forecastKey(to.source, to.coordinates, to.timeZone),
  );
}

export function carryOverWarningsQueries(
  queryClient: QueryClient,
  country: string,
  from: Coordinates,
  to: Coordinates,
): void {
  for (const lang of UI_LANGUAGES) {
    carryOverQuery(queryClient, warningsKey(country, from, lang), warningsKey(country, to, lang));
  }
}

export function removeUnusedForecastQuery(
  queryClient: QueryClient,
  removed: ForecastTarget,
  remaining: readonly ForecastTarget[],
): void {
  if (remaining.some((place) => sameForecastKey(place, removed))) return;
  queryClient.removeQueries({
    queryKey: forecastKey(removed.source, removed.coordinates, removed.timeZone),
    exact: true,
  });
}

export function forecastStaleTime(expiresAt: string | undefined, now: Date): number {
  if (!expiresAt) return 0;
  return now.getTime() >= Date.parse(expiresAt) ? 0 : Infinity;
}

export interface ForecastTarget {
  source: SourceId;
  coordinates: Coordinates;
  timeZone: string;
}

export function forecastQuery(api: Api, now: () => Date, { source, coordinates, timeZone }: ForecastTarget) {
  const [, , lat, lon, tz] = forecastKey(source, coordinates, timeZone);
  return queryOptions({
    queryKey: forecastKey(source, coordinates, timeZone),
    queryFn: async (): Promise<Forecast> => {
      const res = await api.api.forecast.$get({ query: { source, lat: String(lat), lon: String(lon), tz } });
      if (!res.ok) throw await apiError(res);
      return (await res.json()) as Forecast;
    },
    staleTime: (query) => forecastStaleTime(query.state.data?.expiresAt, now()),
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    gcTime: FORECAST_GC_TIME_MS,
  });
}

export interface WarningsTarget {
  country: string;
  coordinates: Coordinates;
}

export function warningsKey(country: string, coordinates: Coordinates, lang: UiLanguage) {
  const precise = warningsKind(country) === "feed";
  const lat = (precise ? coordinates.lat : roundCoordinate(coordinates.lat)) + 0;
  const lon = (precise ? coordinates.lon : roundCoordinate(coordinates.lon)) + 0;
  return ["warnings", country.toUpperCase(), lat, lon, lang] as const;
}

export function warningsStaleTime(data: WarningsResponse | undefined, now: Date): number {
  if (!data || !("fetchedAt" in data)) return 0;
  const expiresAt = data.expiresAt ? Date.parse(data.expiresAt) : Date.parse(data.fetchedAt) + WARNINGS_MAX_AGE;
  return now.getTime() >= expiresAt ? 0 : Infinity;
}

export function warningsQuery(
  api: Api,
  now: () => Date,
  { country, coordinates }: WarningsTarget,
  lang: UiLanguage,
) {
  const key = warningsKey(country, coordinates, lang);
  const [, code, lat, lon] = key;
  return queryOptions({
    queryKey: key,
    queryFn: async (): Promise<WarningsResponse> => {
      const res = await api.api.warnings.$get({ query: { country: code, lat: String(lat), lon: String(lon), lang } });
      if (!res.ok) throw await apiError(res);
      return (await res.json()) as WarningsResponse;
    },
    enabled: warningsSource(country) !== undefined,
    staleTime: (query) => warningsStaleTime(query.state.data, now()),
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchInterval: false,
  });
}

export function radarKey(country: string) {
  return ["radar", radarSource(country)] as const;
}

export function radarQuery(api: Api, now: () => Date, country: string) {
  return queryOptions({
    queryKey: radarKey(country),
    queryFn: async (): Promise<RadarResponse> => {
      const res = await api.api.radar.$get({ query: { country: country.toUpperCase() } });
      if (!res.ok) throw await apiError(res);
      return (await res.json()) as RadarResponse;
    },
    staleTime: (query) => forecastStaleTime(query.state.data?.expiresAt, now()),
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchInterval: false,
  });
}

export function searchQuery(api: Api, q: string, lang: UiLanguage = "en") {
  return queryOptions({
    queryKey: ["search", lang, q] as const,
    queryFn: async () => {
      const res = await api.api.search.$get({ query: { q, lang } });
      if (!res.ok) throw await apiError(res);
      return res.json();
    },
    enabled: q.length >= MIN_SEARCH_LENGTH,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}

export function sourcesQuery(api: Api, country: string, coordinates: Coordinates) {
  const lat = roundCoordinate(coordinates.lat);
  const lon = roundCoordinate(coordinates.lon);
  return queryOptions({
    queryKey: ["sources", country, lat, lon] as const,
    queryFn: async () => {
      const res = await api.api.sources.$get({ query: { country, lat: String(lat), lon: String(lon) } });
      if (!res.ok) throw await apiError(res);
      return res.json();
    },
    staleTime: Infinity,
  });
}

export function roundToArea(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}

export function sameArea(a: Coordinates, b: Coordinates): boolean {
  return roundToArea(a.lat) === roundToArea(b.lat) && roundToArea(a.lon) === roundToArea(b.lon);
}

export function roundToNamingArea(coordinates: Coordinates): Coordinates {
  return roundCoordinates(coordinates, 3);
}

export function sameNamingArea(a: Coordinates, b: Coordinates): boolean {
  const areaA = roundToNamingArea(a);
  const areaB = roundToNamingArea(b);
  return areaA.lat === areaB.lat && areaA.lon === areaB.lon;
}

export function reverseQuery(api: Api, coordinates: Coordinates, lang: UiLanguage = "en") {
  const { lat, lon } = roundToNamingArea(coordinates);
  return queryOptions({
    queryKey: ["reverse", lang, lat, lon] as const,
    queryFn: async () => {
      const res = await api.api.reverse.$get({ query: { lat: String(lat), lon: String(lon), lang } });
      if (!res.ok) throw await apiError(res);
      return res.json();
    },
    staleTime: Infinity,
  });
}

export function placeQuery(api: Api, id: string, lang: UiLanguage = "en") {
  return queryOptions({
    queryKey: ["place", lang, id] as const,
    queryFn: async () => {
      const res = await api.api.place.$get({ query: { id, lang } });
      if (res.status === 404) return null;
      if (!res.ok) throw await apiError(res);
      return res.json();
    },
    enabled: /^[1-9]\d*$/.test(id),
    staleTime: Infinity,
  });
}
