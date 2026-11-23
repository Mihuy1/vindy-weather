import { createApp } from "./app.ts";
import { createMemoryCache } from "./cache.ts";
import { readConfig } from "./config.ts";

interface Env {
  CONTACT?: string;
}

export default {
  fetch(request, env, ctx) {
    return createApp({
      config: readConfig(env),
      fetch: (input, init) => fetch(input, init),
      cache: createMemoryCache(),
    }).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
