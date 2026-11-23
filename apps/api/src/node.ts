import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";
import { readConfig } from "./config.ts";

const config = readConfig(process.env);
const port = Number(process.env.PORT ?? 8787);
const webDist = path.relative(process.cwd(), path.resolve(import.meta.dirname, "../../web/dist"));

const server = new Hono()
  .route("/", createApp({ config, fetch, cache: createMemoryCache() }))
  .all("/api/*", (c) => c.json({ error: "Not found" }, 404))
  .use("*", serveStatic({ root: webDist }))
  .get("*", serveStatic({ root: webDist, path: "index.html" }));

serve({ fetch: server.fetch, port }, (info) => {
  console.log(`Vindy Weather listening on http://localhost:${info.port}`);
});
