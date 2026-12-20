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
  polygonOnly?: true;
}

const UKRAINE_SEA_AREA = /\b(open sea|black sea|sea of azov|crimean area|karkinitsky gulf|dniester estuary|danube delta|zmiinyi island)\b/i;

const METEO_FRANCE = { name: "Météo-France", url: "https://meteofrance.com/" };
const ITALIAN_AIR_FORCE = { name: "Italian Air Force National Meteorological Service", url: "https://www.meteoam.it/" };

export const METEOALARM_COUNTRIES: readonly MeteoalarmCountry[] = [
  {
    country: "EE",
    feed: "estonia",
    issuer: { name: "Keskkonnaagentuur", url: "https://www.ilmateenistus.ee/" },
    isLand: (areaDesc) => areaDesc.endsWith(" county"),
    polygonOnly: true,
  },
  {
    country: "GB",
    feed: "united-kingdom",
    issuer: { name: "Met Office", url: "https://www.metoffice.gov.uk/" },
    polygonOnly: true,
  },
  {
    country: "LU",
    feed: "luxembourg",
    issuer: { name: "MeteoLux", url: "https://www.meteolux.lu/" },
    polygonOnly: true,
  },
  {
    country: "CH",
    feed: "switzerland",
    issuer: { name: "MeteoSwiss", url: "https://www.meteoswiss.admin.ch/" },
    polygonOnly: true,
  },
  {
    country: "LI",
    feed: "switzerland",
    issuer: { name: "MeteoSwiss", url: "https://www.meteoswiss.admin.ch/" },
    polygonOnly: true,
  },
  {
    country: "SI",
    feed: "slovenia",
    issuer: { name: "Slovenian Environment Agency", url: "https://meteo.arso.gov.si/met/en/" },
    polygonOnly: true,
  },
  {
    country: "LV",
    feed: "latvia",
    issuer: { name: "Latvian Environment, Geology and Meteorology Centre", url: "https://videscentrs.lvgmc.lv/" },
    polygonOnly: true,
  },
  {
    country: "UA",
    feed: "ukraine",
    issuer: { name: "Ukrainian Hydrometeorological Center", url: "https://www.meteo.gov.ua/en/" },
    isLand: (areaDesc) => !UKRAINE_SEA_AREA.test(areaDesc),
    polygonOnly: true,
  },
  {
    country: "AD",
    feed: "andorra",
    issuer: { name: "Servei Meteorològic Nacional", url: "https://www.meteo.ad/" },
    polygonOnly: true,
  },
  {
    country: "IS",
    feed: "iceland",
    issuer: { name: "Icelandic Meteorological Office", url: "https://en.vedur.is/" },
    polygonOnly: true,
  },
  {
    country: "IL",
    feed: "israel",
    issuer: { name: "Israel Meteorological Service", url: "https://ims.gov.il/en" },
    isLand: (areaDesc) => !areaDesc.startsWith("Sea - "),
    polygonOnly: true,
  },
  { country: "FR", feed: "france", issuer: METEO_FRANCE },
  { country: "MC", feed: "france", issuer: METEO_FRANCE },
  { country: "NL", feed: "netherlands", issuer: { name: "KNMI", url: "https://www.knmi.nl/" } },
  { country: "AT", feed: "austria", issuer: { name: "GeoSphere Austria", url: "https://www.geosphere.at/en" } },
  { country: "BE", feed: "belgium", issuer: { name: "Royal Meteorological Institute of Belgium", url: "https://www.meteo.be/en" } },
  {
    country: "BA",
    feed: "bosnia-herzegovina",
    issuer: {
      name: "Federal Hydrometeorological Institute and Republic Hydrometeorological Service of Republika Srpska",
      url: "https://www.fhmzbih.gov.ba/",
    },
  },
  { country: "BG", feed: "bulgaria", issuer: { name: "National Institute of Meteorology and Hydrology", url: "https://www.meteo.bg/en" } },
  { country: "HR", feed: "croatia", issuer: { name: "Croatian Meteorological and Hydrological Service", url: "https://meteo.hr/index_en.php" } },
  { country: "CY", feed: "cyprus", issuer: { name: "Department of Meteorology", url: "https://www.dom.org.cy/" } },
  { country: "CZ", feed: "czechia", issuer: { name: "Czech Hydrometeorological Institute", url: "https://www.chmi.cz/?l=en" } },
  { country: "DK", feed: "denmark", issuer: { name: "DMI", url: "https://www.dmi.dk/" } },
  { country: "GR", feed: "greece", issuer: { name: "Hellenic National Meteorological Service", url: "https://www.emy.gr/" } },
  { country: "HU", feed: "hungary", issuer: { name: "HungaroMet", url: "https://www.met.hu/en/" } },
  { country: "IT", feed: "italy", issuer: ITALIAN_AIR_FORCE },
  { country: "SM", feed: "italy", issuer: ITALIAN_AIR_FORCE },
  { country: "VA", feed: "italy", issuer: ITALIAN_AIR_FORCE },
  { country: "LT", feed: "lithuania", issuer: { name: "Lithuanian Hydrometeorological Service", url: "https://www.meteo.lt/en/" } },
  { country: "MT", feed: "malta", issuer: { name: "Malta International Airport MetOffice", url: "https://www.maltairport.com/weather/" } },
  { country: "MD", feed: "moldova", issuer: { name: "Meteorology and Environmental Monitoring Authority", url: "https://www.meteo.md/" } },
  { country: "ME", feed: "montenegro", issuer: { name: "Institute of Hydrometeorology and Seismology", url: "https://www.meteo.co.me/" } },
  { country: "MK", feed: "republic-of-north-macedonia", issuer: { name: "National Hydrometeorological Service", url: "https://uhmr.gov.mk/" } },
  {
    country: "PL",
    feed: "poland",
    issuer: { name: "Institute of Meteorology and Water Management – National Research Institute", url: "https://www.imgw.pl/en" },
  },
  { country: "PT", feed: "portugal", issuer: { name: "IPMA", url: "https://www.ipma.pt/en/" } },
  { country: "RO", feed: "romania", issuer: { name: "National Meteorological Administration", url: "https://www.meteoromania.ro/" } },
  { country: "RS", feed: "serbia", issuer: { name: "Republic Hydrometeorological Service of Serbia", url: "https://www.hidmet.gov.rs/" } },
  { country: "SK", feed: "slovakia", issuer: { name: "Slovak Hydrometeorological Institute", url: "https://www.shmu.sk/en/" } },
  { country: "ES", feed: "spain", issuer: { name: "AEMET", url: "https://www.aemet.es/en/" } },
];

export function meteoalarmWarningsSource({ country, issuer }: MeteoalarmCountry): WarningsSource & { wrapper: Wrapper } {
  return { id: `meteoalarm-${country.toLowerCase()}`, name: issuer.name, country, wrapper: METEOALARM_WRAPPER };
}
