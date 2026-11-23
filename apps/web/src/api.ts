import type { AppType } from "@vindy/api";
import { hc } from "hono/client";

export const api = hc<AppType>("/");
