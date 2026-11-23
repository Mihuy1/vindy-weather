import { Hono } from "hono";
import type { Config } from "./config.ts";

/** Routes, independent of the deployment. Each entry point supplies the config (and later the runtime interfaces). */
export function createApp(_config: Config) {
  return new Hono().basePath("/api").get("/health", (c) => c.json({ ok: true }));
}

export type AppType = ReturnType<typeof createApp>;
