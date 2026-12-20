import { createAssetBoundaryReader, type BoundaryAssets } from "../../src/boundary-files-cloudflare.ts";
import { createCheckApp } from "./app.ts";

interface Env {
  ASSETS: BoundaryAssets;
  BOUNDARY_VERSION: string;
}

let app: ReturnType<typeof createCheckApp> | undefined;

export default {
  fetch(request: Request, env: Env) {
    app ??= createCheckApp(createAssetBoundaryReader(env.ASSETS), env.BOUNDARY_VERSION);
    return app.fetch(request);
  },
};
