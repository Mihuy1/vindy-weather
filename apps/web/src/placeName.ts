import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { PlaceLookupResponse } from "@vindy/core";
import { useServices, useUiLanguage } from "./AppContext.tsx";
import { placeQuery, reverseQuery } from "./query.ts";
import type { Place, PlacesStore } from "./store/places.ts";

export function subscribeToPlaceUpgrades(queryClient: QueryClient, places: PlacesStore): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const key = event.query.queryKey;
    if (key[0] !== "place" || typeof key[2] !== "string") return;
    const data = event.query.state.data as PlaceLookupResponse | null | undefined;
    if (!data || typeof data !== "object" || data.id !== key[2] || !data.coordinates) return;
    for (const place of places.getSnapshot().places) {
      if (!place.isCurrentLocation && place.openMeteoId === data.id) {
        places.upgradePlaceCoordinates(place.id, data.id, data.coordinates);
      }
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
