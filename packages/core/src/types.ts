export type SourceId = "fmi" | "smhi" | "metno" | "nws" | "openmeteo";

export type SourceKind = "official" | "aggregator";

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface FetchContext {
  fetch: typeof fetch;
  userAgent: string;
}

export interface SourceAdapter {
  id: SourceId;
  kind: SourceKind;
  covers(coordinates: Coordinates): boolean;
  // fetchForecast(coordinates, ctx): Promise<Forecast> is added with the first adapter.
}
