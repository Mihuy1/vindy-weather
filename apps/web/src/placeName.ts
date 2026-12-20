import { hashKey, useQuery, type QueryClient } from "@tanstack/react-query";
import type { PlaceLookupResponse } from "@vindy/core";
import { useServices, useUiLanguage } from "./AppContext.tsx";
import { UI_LANGUAGES } from "./i18n/index.ts";
import { placeQuery, reverseQuery, warningsKey } from "./query.ts";
import { canUpgradePlaceCoordinates, type Place, type PlacesStore } from "./store/places.ts";

export function subscribeToPlaceUpgrades(queryClient: QueryClient, places: PlacesStore): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (event.query.queryKey[0] !== "place") return;
    const data = event.query.state.data as PlaceLookupResponse | null | undefined;
    if (!data) return;
    for (const place of places.getSnapshot().places) {
      if (!canUpgradePlaceCoordinates(place, data.id, data.coordinates)) continue;
      for (const lang of UI_LANGUAGES) {
        const oldKey = warningsKey(place.country, place.coordinates, lang);
        const newKey = warningsKey(place.country, data.coordinates, lang);
        if (hashKey(oldKey) === hashKey(newKey)) continue;
        const oldQuery = queryClient.getQueryCache().find({ queryKey: oldKey, exact: true });
        if (!oldQuery || oldQuery.state.data === undefined) continue;
        if (queryClient.getQueryData(newKey) !== undefined) continue;
        queryClient.setQueryData(newKey, oldQuery.state.data, { updatedAt: oldQuery.state.dataUpdatedAt });
        void queryClient.invalidateQueries({ queryKey: newKey, exact: true, refetchType: "none" });
      }
      places.upgradePlaceCoordinates(place.id, data.id, data.coordinates);
    }
  });
}

export function usePlaceName(place: Place): string {
  const { api } = useServices();
  const lang = useUiLanguage();
  const openMeteoId = place.isCurrentLocation ? undefined : place.openMeteoId;
  const placeLookup = useQuery({
    ...placeQuery(api, openMeteoId ?? "", lang),
    enabled: openMeteoId !== undefined && /^[1-9]\d*$/.test(openMeteoId),
  });
  const reverseLookup = useQuery({
    ...reverseQuery(api, place.coordinates, lang),
    enabled: Boolean(place.isCurrentLocation),
  });
  if (place.isCurrentLocation) return reverseLookup.data?.name ?? place.name;
  if (openMeteoId !== undefined) return placeLookup.data?.name ?? place.name;
  return place.name;
}
