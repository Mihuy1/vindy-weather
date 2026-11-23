import { createApp, type AppType } from "./app.ts";
import { createCloudflareCache } from "./cache-cloudflare.ts";
import { readConfig } from "./config.ts";

interface Env {
  CONTACT?: string;
}

let cached: { contact: string; app: AppType } | undefined;

function getApp(env: Env): AppType {
  const config = readConfig(env);
  if (cached?.contact !== config.contact) {
    cached = {
      contact: config.contact,
      app: createApp({
        config,
        fetch: (input, init) => fetch(input, init),
        cache: createCloudflareCache(),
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
