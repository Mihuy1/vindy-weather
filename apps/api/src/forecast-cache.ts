import {
  roundCoordinates,
  type Coordinates,
  type FetchContext,
  type SourceAdapter,
  type SourceForecast,
  type SourceId,
} from "@vindy/core";
import { retainUntilFromExpiry, type ForecastCache } from "./cache.ts";

export function forecastCacheKey(source: SourceId, coordinates: Coordinates): string {
  const rounded = roundCoordinates(coordinates);
  return `${source}:${rounded.lat.toFixed(4)},${rounded.lon.toFixed(4)}`;
}

export async function getCachedForecast(
  cache: ForecastCache,
  adapter: SourceAdapter,
  coordinates: Coordinates,
  ctx: FetchContext,
): Promise<SourceForecast> {
  const rounded = roundCoordinates(coordinates);
  const key = forecastCacheKey(adapter.id, rounded);
  const existing = await cache.get(key);
  if (existing && ctx.now().getTime() < Date.parse(existing.expiresAt)) {
    return existing.value;
  }

  const forecast = await adapter.fetchForecast(rounded, ctx);
  await cache.put(key, {
    value: forecast,
    expiresAt: forecast.expiresAt,
    retainUntil: retainUntilFromExpiry(forecast.expiresAt),
  });
  return forecast;
}
