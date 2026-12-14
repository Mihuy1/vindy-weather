import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCondition } from "../conditions.ts";
import { isDaylight } from "../daylight.ts";
import { OutOfCoverageError, SourceUnavailableError } from "../errors.ts";
import type { FetchContext } from "../types.ts";
import { METIE_ATTRIBUTION } from "./attribution.ts";
import { metie, metieForecastUrl } from "./metie.ts";
import { METIE_DARK_PAIRED_CODES, METIE_SYMBOL_CODES, mapMetieSymbol } from "./symbol.ts";

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/metie/${name}`, import.meta.url), "utf8");

const DUBLIN_XML = fixture("dublin.xml");
const NEW_YORK_XML = fixture("new-york.xml");
const DUBLIN = { lat: 53.3498, lon: -6.2603 };
const NOW = new Date("2026-12-13T11:30:00Z");

function contextWith(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  now = NOW,
): FetchContext {
  return {
    fetch: (input, init) => Promise.resolve(handler(String(input), init)),
    userAgent: "vindy-weather/0.1 (test@example.com)",
    now: () => now,
  };
}

describe("Met Éireann coverage", () => {
  it("covers Ireland only, and leaves GB unchanged", () => {
    expect(metie.covers({ country: "IE", coordinates: DUBLIN })).toBe(true);
    expect(metie.covers({ country: "ie", coordinates: DUBLIN })).toBe(true);
    for (const country of ["GB", "FI", "SE", "NO", "US", "DE", "FR", ""]) {
      expect(metie.covers({ country, coordinates: { lat: 54.5973, lon: -5.9301 } })).toBe(false);
    }
  });
});

describe("Met Éireann source symbols", () => {
  const BASE_CODES = [
    [1, "Sun", "clear"],
    [2, "LightCloud", "mostly-clear"],
    [3, "PartlyCloud", "partly-cloudy"],
    [4, "Cloud", "overcast"],
    [5, "LightRainSun", "rain-showers"],
    [6, "LightRainThunderSun", "thundershowers"],
    [7, "SleetSun", "sleet-showers"],
    [8, "SnowSun", "snow-showers"],
    [9, "LightRain", "rain"],
    [10, "Rain", "heavy-rain"],
    [11, "RainThunder", "thundershowers"],
    [12, "Sleet", "sleet"],
    [13, "Snow", "snow"],
    [14, "SnowThunder", "thundershowers"],
    [15, "Fog", "fog"],
    [20, "SleetSunThunder", "thundershowers"],
    [21, "SnowSunThunder", "thundershowers"],
    [22, "LightRainThunder", "thundershowers"],
    [23, "SleetThunder", "thundershowers"],
    [24, "DrizzleThunderSun", "thundershowers"],
    [25, "RainThunderSun", "thundershowers"],
    [26, "LightSleetThunderSun", "thundershowers"],
    [27, "HeavySleetThunderSun", "thundershowers"],
    [28, "LightSnowThunderSun", "thundershowers"],
    [29, "HeavySnowThunderSun", "thundershowers"],
    [30, "DrizzleThunder", "thundershowers"],
    [31, "LightSleetThunder", "thundershowers"],
    [32, "HeavySleetThunder", "thundershowers"],
    [33, "LightSnowThunder", "thundershowers"],
    [34, "HeavySnowThunder", "thundershowers"],
    [40, "DrizzleSun", "light-rain-showers"],
    [41, "RainSun", "heavy-rain-showers"],
    [42, "LightSleetSun", "light-sleet-showers"],
    [43, "HeavySleetSun", "heavy-sleet-showers"],
    [44, "LightSnowSun", "light-snow-showers"],
    [45, "HeavySnowSun", "heavy-snow-showers"],
    [46, "Drizzle", "light-rain"],
    [47, "LightSleet", "light-sleet"],
    [48, "HeavySleet", "heavy-sleet"],
    [49, "LightSnow", "light-snow"],
    [50, "HeavySnow", "heavy-snow"],
  ] as const;

  it("maps every documented base code and every 100+ / Dark_ night variant", () => {
    expect(Object.keys(METIE_SYMBOL_CODES)).toHaveLength(BASE_CODES.length);
    for (const [code, id, expected] of BASE_CODES) {
      const mapped = mapMetieSymbol(code, id);
      expect(isCondition(mapped.condition)).toBe(true);
      expect(mapped).toEqual({ condition: expected });

      if (METIE_DARK_PAIRED_CODES.has(code)) {
        expect(mapMetieSymbol(code + 100, `Dark_${id}`)).toEqual({ condition: expected, isDaylight: false });
        expect(mapMetieSymbol(code + 100)).toEqual({ condition: expected, isDaylight: false });
        expect(mapMetieSymbol(code, `Dark_${id}`)).toEqual({ condition: expected, isDaylight: false });
      } else {
        expect(() => mapMetieSymbol(code + 100, `Dark_${id}`)).toThrow();
        expect(() => mapMetieSymbol(code, `Dark_${id}`)).toThrow();
      }
    }
  });

  it("rejects code 0 (Error) and unknown symbol codes", () => {
    for (const code of [0, -1, 16, 17, 18, 19, 35, 39, 51, 99, 100, 104, 109, 115, 146, 200, 1.5, NaN]) {
      expect(() => mapMetieSymbol(code), String(code)).toThrow();
    }
  });
});

describe("Met Éireann forecast adapter", () => {
  it("requests locationforecast with 4-decimal rounded coordinates and User-Agent, and parses Dublin", async () => {
    let seenUrl = "";
    let seenUserAgent: string | null = null;
    const forecast = await metie.fetchForecast(
      { lat: 53.3498123, lon: -6.2603456 },
      contextWith((url, init) => {
        seenUrl = url;
        seenUserAgent = new Headers(init?.headers).get("User-Agent");
        return new Response(DUBLIN_XML, { status: 200, headers: { "Content-Type": "application/xml" } });
      }),
    );

    expect(seenUrl).toBe(metieForecastUrl(DUBLIN));
    expect(seenUrl).toBe("https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast?lat=53.3498&long=-6.2603");
    expect(seenUserAgent).toBe("vindy-weather/0.1 (test@example.com)");

    expect(forecast.source).toBe("metie");
    expect(forecast.coordinates).toEqual(DUBLIN);
    expect(forecast.attribution).toEqual(METIE_ATTRIBUTION);
    expect(forecast.fetchedAt).toBe("2026-12-13T11:30:00.000Z");
    expect(forecast.expiresAt).toBe("2026-12-13T12:30:00.000Z");

    expect(forecast.intervals.length).toBeGreaterThan(100);
    const durations = new Set(forecast.intervals.map((i) => i.durationHours));
    expect(durations).toEqual(new Set([1, 3, 6]));

    const first = forecast.intervals[0]!;
    expect(first).toEqual({
      time: "2026-12-13T11:00:00.000Z",
      durationHours: 1,
      condition: "overcast",
      isDaylight: true,
      temperature: 9.5,
      dewPoint: 5.1,
      windSpeed: 5,
      windDirection: 243.6,
      windGust: 9.7,
      humidity: 74.4,
      pressure: 1017.7,
      cloudCover: 99.9,
      precipitation: 0,
      precipitationMin: 0,
      precipitationMax: 0,
      precipitationChance: 0,
    });

    const rainy = forecast.intervals.find((i) => (i.precipitationMax ?? 0) > 0 && (i.precipitationChance ?? 0) > 0);
    expect(rainy).toBeDefined();
    expect(rainy!.precipitation).toBeTypeOf("number");
    expect(rainy!.precipitationMin).toBeTypeOf("number");
    expect(rainy!.precipitationMax).toBeGreaterThan(0);
    expect(rainy!.precipitationChance).toBeGreaterThan(0);

    const midnight = forecast.intervals.find((i) => i.time === "2026-12-14T23:00:00.000Z");
    expect(midnight).toBeDefined();
    expect(midnight!.isDaylight).toBe(isDaylight(DUBLIN, new Date("2026-12-14T23:00:00.000Z")));
    expect(midnight!.isDaylight).toBe(false);
  });

  it("derives isDaylight=false from Dark_ / 100+ night symbols and leaves absent fields unset", async () => {
    const xml = `<weatherdata created="2026-06-21T12:00:00Z"><meta/><product class="pointData">
      <time datatype="forecast" from="2026-06-21T13:00:00Z" to="2026-06-21T13:00:00Z">
        <location altitude="36" latitude="53.3498" longitude="-6.2603">
          <temperature id="TTT" unit="celsius" value="18.2"/>
        </location>
      </time>
      <time datatype="forecast" from="2026-06-21T12:00:00Z" to="2026-06-21T13:00:00Z">
        <location altitude="36" latitude="53.3498" longitude="-6.2603">
          <symbol id="Dark_Sun" number="101"/>
        </location>
      </time>
    </product></weatherdata>`;

    const forecast = await metie.fetchForecast(DUBLIN, contextWith(() => new Response(xml, { status: 200 })));
    expect(forecast.intervals).toEqual([
      {
        time: "2026-06-21T12:00:00.000Z",
        durationHours: 1,
        condition: "clear",
        isDaylight: false,
        temperature: 18.2,
      },
    ]);
  });

  it("throws OutOfCoverageError on an empty <product/> (New York saved response)", async () => {
    await expect(
      metie.fetchForecast(
        { lat: 40.7128, lon: -74.006 },
        contextWith(() => new Response(NEW_YORK_XML, { status: 200 })),
      ),
    ).rejects.toBeInstanceOf(OutOfCoverageError);
  });

  it("throws OutOfCoverageError on an empty <product></product> pair", async () => {
    const xml = `<weatherdata><meta/><product class="pointData">  </product></weatherdata>`;
    await expect(
      metie.fetchForecast(DUBLIN, contextWith(() => new Response(xml, { status: 200 }))),
    ).rejects.toBeInstanceOf(OutOfCoverageError);
  });

  it("throws SourceUnavailableError on upstream HTTP error, network error, malformed XML, or unknown/Error symbol", async () => {
    await expect(
      metie.fetchForecast(DUBLIN, contextWith(() => new Response("error", { status: 503 }))),
    ).rejects.toBeInstanceOf(SourceUnavailableError);

    await expect(
      metie.fetchForecast(
        DUBLIN,
        contextWith(() => {
          throw new Error("ECONNRESET");
        }),
      ),
    ).rejects.toBeInstanceOf(SourceUnavailableError);

    await expect(
      metie.fetchForecast(DUBLIN, contextWith(() => new Response("<html>not xml</html>", { status: 200 }))),
    ).rejects.toBeInstanceOf(SourceUnavailableError);

    const errorSymbolXml = `<weatherdata><meta/><product class="pointData">
      <time datatype="forecast" from="2026-12-13T11:00:00Z" to="2026-12-13T12:00:00Z">
        <location><symbol id="Error" number="0"/></location>
      </time>
    </product></weatherdata>`;
    await expect(
      metie.fetchForecast(DUBLIN, contextWith(() => new Response(errorSymbolXml, { status: 200 }))),
    ).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
