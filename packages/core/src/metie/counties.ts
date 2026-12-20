export interface IrishCounty {
  code: string;
  name: string;
}

export const irishCounties: ReadonlyMap<string, IrishCounty> = new Map(
  [
    { code: "EI01", name: "Carlow" },
    { code: "EI02", name: "Cavan" },
    { code: "EI03", name: "Clare" },
    { code: "EI04", name: "Cork" },
    { code: "EI06", name: "Donegal" },
    { code: "EI07", name: "Dublin" },
    { code: "EI10", name: "Galway" },
    { code: "EI11", name: "Kerry" },
    { code: "EI12", name: "Kildare" },
    { code: "EI13", name: "Kilkenny" },
    { code: "EI14", name: "Leitrim" },
    { code: "EI15", name: "Laois" },
    { code: "EI16", name: "Limerick" },
    { code: "EI18", name: "Longford" },
    { code: "EI19", name: "Louth" },
    { code: "EI20", name: "Mayo" },
    { code: "EI21", name: "Meath" },
    { code: "EI22", name: "Monaghan" },
    { code: "EI23", name: "Offaly" },
    { code: "EI24", name: "Roscommon" },
    { code: "EI25", name: "Sligo" },
    { code: "EI26", name: "Tipperary" },
    { code: "EI27", name: "Waterford" },
    { code: "EI29", name: "Westmeath" },
    { code: "EI30", name: "Wexford" },
    { code: "EI31", name: "Wicklow" },
  ].map((county) => [county.code, county]),
);
