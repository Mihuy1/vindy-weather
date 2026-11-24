import { createMemoryCache } from "./cache.ts";
import { describeForecastCache } from "./cache-suite.ts";

describeForecastCache("memory", (now) => ({ cache: createMemoryCache(now) }));
