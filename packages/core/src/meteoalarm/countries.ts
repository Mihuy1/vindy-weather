import type { WarningsSource, Wrapper } from "../types.ts";

export const METEOALARM_WRAPPER: Wrapper = {
  name: "MeteoAlarm",
  url: "https://www.meteoalarm.org/",
};

export interface MeteoalarmCountry {
  country: string;
  feed: string;
  issuer: { name: string; url: string };
  isLand(areaDesc: string): boolean;
}

export const METEOALARM_COUNTRIES: readonly MeteoalarmCountry[] = [
  {
    country: "EE",
    feed: "feeds-estonia",
    issuer: { name: "Keskkonnaagentuur", url: "https://www.ilmateenistus.ee/" },
    isLand: (areaDesc) => areaDesc.endsWith(" county"),
  },
];

export function meteoalarmWarningsSource({ country, issuer }: MeteoalarmCountry): WarningsSource & { wrapper: Wrapper } {
  return { id: `meteoalarm-${country.toLowerCase()}`, name: issuer.name, country, wrapper: METEOALARM_WRAPPER };
}
