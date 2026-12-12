import { useQuery } from "@tanstack/react-query";
import { useServices, useUiLanguage } from "./AppContext.tsx";
import { placeQuery, reverseQuery } from "./query.ts";
import type { Place } from "./store/places.ts";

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
