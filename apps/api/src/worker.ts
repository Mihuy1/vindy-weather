import { createApp, type AppType } from "./app.ts";
import { createAssetBoundaryReader } from "./boundary-files-cloudflare.ts";
import { createCloudflareCache } from "./cache-cloudflare.ts";
import { readConfig } from "./config.ts";

interface Env {
  ASSETS: Fetcher;
  CONTACT?: string;
  NOMINATIM_URL?: string;
}

let cached: { contact: string; nominatimUrl: string | null | undefined; app: AppType } | undefined;

function getApp(env: Env): AppType {
  const config = readConfig(env);
  if (cached?.contact !== config.contact || cached.nominatimUrl !== config.nominatimUrl) {
    cached = {
      contact: config.contact,
      nominatimUrl: config.nominatimUrl,
      app: createApp({
        config,
        fetch: (input, init) => fetch(input, init),
        cache: createCloudflareCache(),
        readBoundaryFile: createAssetBoundaryReader(env.ASSETS),
      }),
    };
  }
  return cached.app;
}

export default {
  fetch(request, env, ctx) {
    return getApp(env).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
