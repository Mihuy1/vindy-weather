import { describe, expect, it } from "vitest";
import { BRIGHT_SKY_WRAPPER } from "./dwd/attribution.ts";
import { METEOALARM_WRAPPER } from "./meteoalarm/countries.ts";
import { metno } from "./metno/metno.ts";
import { openmeteo } from "./openmeteo/openmeteo.ts";
import { warningsSource } from "./policy.ts";
import { coveringSources, defaultSource } from "./sources.ts";
import type { PlaceRef, WarningsSource } from "./types.ts";

describe("defaultSource", () => {
  it.each([
    ["FI", "fmi"],
    ["fi", "fmi"],
    ["SE", "smhi"],
    ["se", "smhi"],
    ["NO", "metno"],
    ["no", "metno"],
    ["US", "nws"],
    ["us", "nws"],
    ["PR", "nws"],
    ["VI", "nws"],
    ["GU", "nws"],
    ["AS", "nws"],
    ["MP", "nws"],
    ["pr", "nws"],
    ["DE", "dwd"],
    ["de", "dwd"],
    ["IE", "metie"],
    ["ie", "metie"],
    ["GB", "openmeteo"],
    ["JP", "openmeteo"],
    ["DK", "openmeteo"],
    ["EE", "openmeteo"],
    ["LV", "openmeteo"],
    ["LT", "openmeteo"],
    ["SJ", "openmeteo"],
    ["jp", "openmeteo"],
  ] as const)("returns %s -> %s", (country, expected) => {
    expect(defaultSource(country)).toBe(expected);
  });
});

describe("coveringSources", () => {
  const places: [string, PlaceRef, string[]][] = [
    ["Finland", { country: "FI", coordinates: { lat: 60.1699, lon: 24.9384 } }, ["fmi", "smhi", "metno"]],
    ["Sweden", { country: "SE", coordinates: { lat: 59.3293, lon: 18.0686 } }, ["fmi", "smhi", "metno"]],
    ["Norway", { country: "NO", coordinates: { lat: 59.9139, lon: 10.7522 } }, ["fmi", "smhi", "metno"]],
    ["Svalbard (NO)", { country: "NO", coordinates: { lat: 78.2232, lon: 15.6267 } }, ["fmi", "smhi", "metno"]],
    ["Svalbard (SJ)", { country: "SJ", coordinates: { lat: 78.2232, lon: 15.6267 } }, ["metno", "openmeteo"]],
    ["Denmark", { country: "DK", coordinates: { lat: 55.6761, lon: 12.5683 } }, ["fmi", "smhi", "metno", "openmeteo"]],
    ["Estonia", { country: "EE", coordinates: { lat: 59.437, lon: 24.7536 } }, ["fmi", "smhi", "metno", "openmeteo"]],
    ["Latvia", { country: "LV", coordinates: { lat: 56.9496, lon: 24.1052 } }, ["fmi", "smhi", "metno", "openmeteo"]],
    ["Lithuania", { country: "LT", coordinates: { lat: 54.6872, lon: 25.2797 } }, ["fmi", "smhi", "metno", "openmeteo"]],
    ["United States", { country: "US", coordinates: { lat: 40.7128, lon: -74.006 } }, ["metno", "nws"]],
    ["Puerto Rico", { country: "PR", coordinates: { lat: 18.4655, lon: -66.1057 } }, ["metno", "nws"]],
    ["US Virgin Islands", { country: "VI", coordinates: { lat: 18.3358, lon: -64.8963 } }, ["metno", "nws"]],
    ["Guam", { country: "GU", coordinates: { lat: 13.4443, lon: 144.7937 } }, ["metno", "nws"]],
    ["American Samoa", { country: "AS", coordinates: { lat: -14.271, lon: -170.1322 } }, ["metno", "nws"]],
    ["Northern Mariana Islands", { country: "MP", coordinates: { lat: 15.185, lon: 145.7467 } }, ["metno", "nws"]],
    ["Germany", { country: "DE", coordinates: { lat: 52.52, lon: 13.405 } }, ["metno", "dwd"]],
    ["Ireland", { country: "IE", coordinates: { lat: 53.3498, lon: -6.2603 } }, ["metno", "metie"]],
    ["United Kingdom", { country: "GB", coordinates: { lat: 54.5973, lon: -5.9301 } }, ["metno", "openmeteo"]],
    ["Japan", { country: "JP", coordinates: { lat: 35.6762, lon: 139.6503 } }, ["metno", "openmeteo"]],
  ];

  it.each(places)("returns the expected covering sources for %s", (_label, place, expectedIds) => {
    const ids = coveringSources(place).map((adapter) => adapter.id);
    expect(ids).toEqual(expectedIds);
    expect(ids).toContain(defaultSource(place.country));
  });

  it("handles lowercase country codes", () => {
    const ids = coveringSources({ country: "fi", coordinates: { lat: 60.1699, lon: 24.9384 } }).map((s) => s.id);
    expect(ids).toEqual(["fmi", "smhi", "metno"]);
  });

  it("filters only the provided adapters when given a custom list", () => {
    const place: PlaceRef = { country: "FI", coordinates: { lat: 60.1699, lon: 24.9384 } };
    expect(coveringSources(place, [metno, openmeteo]).map((s) => s.id)).toEqual(["metno"]);
  });
});

describe("warningsSource", () => {
  it.each<[string, WarningsSource | undefined]>([
    ["FI", { id: "fmi", name: "FMI", country: "FI" }],
    ["fi", { id: "fmi", name: "FMI", country: "FI" }],
    ["SE", { id: "smhi", name: "SMHI", country: "SE" }],
    ["NO", { id: "metno", name: "MET Norway", country: "NO" }],
    ["US", { id: "nws", name: "NWS", country: "US" }],
    ["PR", { id: "nws", name: "NWS", country: "US" }],
    ["VI", { id: "nws", name: "NWS", country: "US" }],
    ["GU", { id: "nws", name: "NWS", country: "US" }],
    ["AS", { id: "nws", name: "NWS", country: "US" }],
    ["MP", { id: "nws", name: "NWS", country: "US" }],
    ["DE", { id: "dwd", name: "DWD", country: "DE", wrapper: BRIGHT_SKY_WRAPPER }],
    ["de", { id: "dwd", name: "DWD", country: "DE", wrapper: BRIGHT_SKY_WRAPPER }],
    ["RU", undefined],
    ["FR", undefined],
    ["DK", undefined],
    ["EE", { id: "meteoalarm-ee", name: "Keskkonnaagentuur", country: "EE", wrapper: METEOALARM_WRAPPER }],
    ["ee", { id: "meteoalarm-ee", name: "Keskkonnaagentuur", country: "EE", wrapper: METEOALARM_WRAPPER }],
    ["IE", { id: "metie", name: "Met Éireann", country: "IE" }],
    ["ie", { id: "metie", name: "Met Éireann", country: "IE" }],
    ["GB", undefined],
    ["JP", undefined],
    ["SJ", undefined],
  ])("returns %s -> %j", (country, expected) => {
    expect(warningsSource(country)).toEqual(expected);
  });
});
