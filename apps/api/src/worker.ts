// Entry point for the Cloudflare deployment. Static files are served by Workers static assets.
import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";

interface Env {
  CONTACT?: string;
}

export default {
  fetch(request, env, ctx) {
    return createApp({ config: readConfig(env), fetch: (input, init) => fetch(input, init) }).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
