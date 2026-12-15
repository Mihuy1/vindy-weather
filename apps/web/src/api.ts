import type { AppType, ErrorBody } from "@vindy/api";
import type { RadarSourceId, SourceId, WarningsSourceId } from "@vindy/core";
import { hc } from "hono/client";

export type Api = ReturnType<typeof createApi>;

export function createApi(fetch: typeof globalThis.fetch, baseUrl = "/") {
  return hc<AppType>(baseUrl, { fetch });
}

export class ApiError extends Error {
  readonly status: number;
  readonly source: SourceId | WarningsSourceId | RadarSourceId | undefined;

  constructor(status: number, body: Partial<ErrorBody>) {
    super(body.error ?? `HTTP ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.source = body.source;
  }
}

export async function apiError(response: { status: number; json(): Promise<unknown> }): Promise<ApiError> {
  const body = await response.json().catch(() => ({}));
  return new ApiError(response.status, typeof body === "object" && body !== null ? (body as Partial<ErrorBody>) : {});
}
