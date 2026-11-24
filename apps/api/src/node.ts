import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app.ts";
import { createSqliteCache } from "./cache-sqlite.ts";
import { readConfig } from "./config.ts";

const config = readConfig(process.env);
const port = Number(process.env.PORT ?? 8787);
const dataDir = process.env.DATA_DIR ?? path.resolve(import.meta.dirname, "../../../data");
const { cache } = createSqliteCache(path.join(dataDir, "cache.sqlite"));
const webDist = path.relative(process.cwd(), path.resolve(import.meta.dirname, "../../web/dist"));

const server = new Hono()
  .route("/", createApp({ config, fetch, cache }))
  .all("/api/*", (c) => c.json({ error: "Not found" }, 404))
  .use("*", serveStatic({ root: webDist }))
  .get("*", serveStatic({ root: webDist, path: "index.html" }));

serve({ fetch: server.fetch, port }, (info) => {
  console.log(`Vindy Weather listening on http://localhost:${info.port}`);
});
