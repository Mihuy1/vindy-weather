import type { WarningsSource, Wrapper } from "../types.ts";

export const METEOALARM_WRAPPER: Wrapper = {
  name: "MeteoAlarm",
  url: "https://www.meteoalarm.org/",
};

export interface MeteoalarmCountry {
  country: string;
  feed: string;
  issuer: { name: string; url: string };
  isLand?: (areaDesc: string) => boolean;
}

const UKRAINE_SEA_AREA = /\b(open sea|black sea|sea of azov|crimean area|karkinitsky gulf|dniester estuary)\b/i;

export const METEOALARM_COUNTRIES: readonly MeteoalarmCountry[] = [
  {
    country: "EE",
    feed: "estonia",
    issuer: { name: "Keskkonnaagentuur", url: "https://www.ilmateenistus.ee/" },
    isLand: (areaDesc) => areaDesc.endsWith(" county"),
  },
  {
    country: "GB",
    feed: "united-kingdom",
    issuer: { name: "Met Office", url: "https://www.metoffice.gov.uk/" },
  },
  {
    country: "LU",
    feed: "luxembourg",
    issuer: { name: "MeteoLux", url: "https://www.meteolux.lu/" },
  },
  {
    country: "CH",
    feed: "switzerland",
    issuer: { name: "MeteoSwiss", url: "https://www.meteoswiss.admin.ch/" },
  },
  {
    country: "LI",
    feed: "switzerland",
    issuer: { name: "MeteoSwiss", url: "https://www.meteoswiss.admin.ch/" },
  },
  {
    country: "SI",
    feed: "slovenia",
    issuer: { name: "Slovenian Environment Agency", url: "https://meteo.arso.gov.si/met/en/" },
  },
  {
    country: "LV",
    feed: "latvia",
    issuer: { name: "Latvian Environment, Geology and Meteorology Centre", url: "https://videscentrs.lvgmc.lv/" },
  },
  {
    country: "UA",
    feed: "ukraine",
    issuer: { name: "Ukrainian Hydrometeorological Center", url: "https://www.meteo.gov.ua/en/" },
    isLand: (areaDesc) => !UKRAINE_SEA_AREA.test(areaDesc),
  },
  {
    country: "AD",
    feed: "andorra",
    issuer: { name: "Servei Meteorològic Nacional", url: "https://www.meteo.ad/" },
  },
  {
    country: "IS",
    feed: "iceland",
    issuer: { name: "Icelandic Meteorological Office", url: "https://en.vedur.is/" },
  },
  {
    country: "IL",
    feed: "israel",
    issuer: { name: "Israel Meteorological Service", url: "https://ims.gov.il/en" },
    isLand: (areaDesc) => !areaDesc.startsWith("Sea - "),
  },
  { country: "FR", feed: "france", issuer: { name: "Météo-France", url: "https://meteofrance.com/" } },
  { country: "NL", feed: "netherlands", issuer: { name: "KNMI", url: "https://www.knmi.nl/" } },
];

export function meteoalarmWarningsSource({ country, issuer }: MeteoalarmCountry): WarningsSource & { wrapper: Wrapper } {
  return { id: `meteoalarm-${country.toLowerCase()}`, name: issuer.name, country, wrapper: METEOALARM_WRAPPER };
}
