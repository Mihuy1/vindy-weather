import { describe, expect, it } from "vitest";
import { radarSource, warningsSource } from "./policy.ts";
import { coveringSources, defaultSource } from "./sources.ts";

describe("defaultSource", () => {
  it.each([
    ["FI", "fmi"],
    ["se", "smhi"],
    ["NO", "metno"],
    ["PR", "nws"],
    ["DE", "dwd"],
    ["IE", "metie"],
    ["GB", "openmeteo"],
    ["EE", "openmeteo"],
    ["JP", "openmeteo"],
  ] as const)("returns %s -> %s", (country, expected) => {
    expect(defaultSource(country)).toBe(expected);
  });
});

describe("coveringSources", () => {
  it.each([
    ["Finland", "fi", { lat: 60.1699, lon: 24.9384 }, ["fmi", "smhi", "metno"]],
    ["Estonia", "EE", { lat: 59.437, lon: 24.7536 }, ["fmi", "smhi", "metno", "openmeteo"]],
    ["Svalbard (SJ)", "SJ", { lat: 78.2232, lon: 15.6267 }, ["metno", "openmeteo"]],
    ["Guam", "GU", { lat: 13.4443, lon: 144.7937 }, ["metno", "nws"]],
    ["Germany", "DE", { lat: 52.52, lon: 13.405 }, ["metno", "dwd"]],
    ["Ireland", "IE", { lat: 53.3498, lon: -6.2603 }, ["metno", "metie"]],
    ["United Kingdom", "GB", { lat: 54.5973, lon: -5.9301 }, ["metno", "openmeteo"]],
    ["Japan", "JP", { lat: 35.6762, lon: 139.6503 }, ["metno", "openmeteo"]],
  ] as const)("offers %s its covering sources, including the default", (_label, country, coordinates, expected) => {
    const ids = coveringSources({ country, coordinates }).map((adapter) => adapter.id);
    expect(ids).toEqual(expected);
    expect(ids).toContain(defaultSource(country));
  });
});

describe("warningsSource", () => {
  it.each([
    ["fi", "fmi"],
    ["SE", "smhi"],
    ["NO", "metno"],
    ["PR", "nws"],
    ["DE", "dwd"],
    ["IE", "metie"],
    ["ee", "meteoalarm-ee"],
    ["DK", undefined],
    ["GB", undefined],
  ] as const)("picks the warnings source for %s: %s", (country, id) => {
    expect(warningsSource(country)?.id).toBe(id);
  });
});

describe("radarSource", () => {
  it.each([
    ["FI", "fmi"],
    ["fi", "fmi"],
    ["se", "librewxr"],
    ["US", "librewxr"],
  ] as const)("picks the radar source for %s: %s", (country, id) => {
    expect(radarSource(country)).toBe(id);
  });
});
