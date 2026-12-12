import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SourceUnavailableError } from "../errors.ts";
import type { FetchContext } from "../types.ts";
import { WARNINGS_MAX_AGE } from "../warnings.ts";
import { metnoWarnings } from "./warnings.ts";

const dir = new URL("../../fixtures/metno-warnings/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, dir), "utf8");

const OSLO = fixture("oslo.json");
const COASTAL_WATERS = fixture("coastal-waters.json");
const LAND = fixture("land.json");
const KRISTIANSAND_NO = fixture("kristiansand.no.json");
const OSLO_META = JSON.parse(fixture("oslo.meta.json")) as { recordedAt: string; headers: { expires: string } };
const KRISTIANSAND_META = JSON.parse(fixture("kristiansand.no.meta.json")) as { recordedAt: string };
const RECORDED_AT = new Date(OSLO_META.recordedAt);

const GALE_ID = "2.49.0.1.578.0.20261126083856.053";
const GALE_CAP = fixture(`cap/${GALE_ID}.xml`);
const CAP_URL = `https://api.met.no/weatherapi/metalerts/2.0/current?cap=${GALE_ID}`;

const ICE_ID = "2.49.0.1.578.0.20261212100707.053";
const SNOW_ID = "2.49.0.1.578.0.20261211075153.008";
const CAPS: Readonly<Record<string, string>> = {
  [GALE_ID]: GALE_CAP,
  [ICE_ID]: fixture(`cap/${ICE_ID}.xml`),
  [SNOW_ID]: fixture(`cap/${SNOW_ID}.xml`),
};

const OSLO_COORDINATES = { lat: 59.9139, lon: 10.7522 };
const COAST = { lat: 60.9, lon: 4.65 };
const KRISTIANSAND = { lat: 58.1467, lon: 7.9956 };

interface Upstream {
  body?: string;
  status?: number;
  expires?: string;
  now?: Date;
  cap?: string | (() => Promise<Response>);
}

function context({ body = LAND, status = 200, expires, now = RECORDED_AT, cap }: Upstream = {}) {
  const calls: { url: string; headers: Headers }[] = [];
  const ctx: FetchContext = {
    fetch: async (input, init) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.includes("current.json")) {
        return new Response(body, { status, headers: expires ? { Expires: expires } : {} });
      }
      const capId = new URL(url).searchParams.get("cap");
      if (capId !== null) {
        if (cap !== undefined) return typeof cap === "string" ? new Response(cap, { status: 200 }) : cap();
        const saved = CAPS[capId];
        if (saved !== undefined) return new Response(saved, { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    },
    userAgent: "VindyWeather/0.0 (test@example.com)",
    now: () => now,
  };
  return { ctx, calls };
}

describe("MET Norway warnings", () => {
  it("asks about the rounded coordinates in English with the operator's User-Agent", async () => {
    const { ctx, calls } = context({ body: OSLO });
    await metnoWarnings.fetchWarnings({ lat: 59.91394, lon: 10.75216 }, ctx);
    expect(calls.map((call) => call.url)).toEqual([
      "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=59.9139&lon=10.7522&lang=en",
    ]);
    expect(calls[0]!.headers.get("User-Agent")).toBe("VindyWeather/0.0 (test@example.com)");
  });

  it("returns no warnings for a place with none", async () => {
    const result = await metnoWarnings.fetchWarnings(OSLO_COORDINATES, context({ body: OSLO }).ctx);
    expect(result).toMatchObject({ source: "metno", fetchedAt: RECORDED_AT.toISOString(), warnings: [] });
  });

  it("expires at MET Norway's Expires when it comes before WARNINGS_MAX_AGE", async () => {
    const expires = OSLO_META.headers.expires;
    const result = await metnoWarnings.fetchWarnings(OSLO_COORDINATES, context({ body: OSLO, expires }).ctx);
    expect(result.expiresAt).toBe(new Date(expires).toISOString());
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBeLessThan(WARNINGS_MAX_AGE);
  });

  it("expires WARNINGS_MAX_AGE after fetching when MET Norway's Expires is later", async () => {
    const expires = new Date(RECORDED_AT.getTime() + 2 * WARNINGS_MAX_AGE).toUTCString();
    const result = await metnoWarnings.fetchWarnings(OSLO_COORDINATES, context({ body: OSLO, expires }).ctx);
    expect(Date.parse(result.expiresAt) - RECORDED_AT.getTime()).toBe(WARNINGS_MAX_AGE);
  });

  it("returns a land warning in English, issued and replacing as its CAP alert says", async () => {
    const { ctx, calls } = context();
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, ctx);
    expect(calls.map((call) => call.url)).toContain(CAP_URL);
    expect(calls.find((call) => call.url === CAP_URL)!.headers.get("User-Agent")).toBe(
      "VindyWeather/0.0 (test@example.com)",
    );
    expect(warnings).toEqual([
      {
        id: GALE_ID,
        replaces: ["2.49.0.1.578.0.20261126072210.063"],
        event: "Gale",
        level: "yellow",
        onset: "2026-11-27T01:00:00.000Z",
        ends: "2026-11-27T10:00:00.000Z",
        issued: "2026-11-26T08:39:06.000Z",
        area: "Fedje - Maaloey",
        description: "From early Friday morning southeast near gale force 7, Friday morning increasing to gale force 8.",
        instruction: "Do not go out in a small boat: High risk of dangerous situations when in a small boat at sea.",
        web: "https://www.met.no/vaer-og-klima/ekstremvaervarsler-og-andre-farevarsler/vaerfenomener-som-kan-gi-farevarsel-fra-met/kuling-stormvarsel-for-kyst-og-naere-fiskebanker",
      },
    ]);
  });

  it("asks for lang=no for nb and returns Norwegian text, and asks for lang=en for fi, sv and en", async () => {
    const { ctx, calls } = context({ body: KRISTIANSAND_NO, now: new Date(KRISTIANSAND_META.recordedAt) });
    const { warnings } = await metnoWarnings.fetchWarnings(KRISTIANSAND, ctx, "nb");
    expect(calls[0]!.url).toBe(
      "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=58.1467&lon=7.9956&lang=no",
    );
    expect(warnings).toEqual([
      {
        id: ICE_ID,
        event: "Is",
        level: "yellow",
        onset: "2026-12-13T23:00:00.000Z",
        ends: "2026-12-14T13:00:00.000Z",
        issued: "2026-12-12T10:24:50.000Z",
        area: "Deler av Agder",
        description:
          "Det er fare for is på grunn av overgang til mildvær. Nedbøren starter som snø, men skal utover mandagen gå over til regn. Regn vil fryse til is på vegbanen og gjøre snødekket vei om til is/hålke. Faren øker først i ytre strøk i vest.",
        instruction:
          "Lokalt vanskelige kjøreforhold: Beregn ekstra tid til transport og kjøring. Bruk riktige dekk og kjør etter forholdene. Våt is i veibanen: Tilpass farten og kjør etter forholdene. Vurder bruk av brodder eller piggsko: Vær oppmerksom på at isen kan være vanskelig å se. Følg utviklingen: Følg med på oppdaterte farevarsler. Sjekk veimeldinger på vegvesen.no/trafikk.",
        web: "https://www.met.no/vaer-og-klima/ekstremvaervarsler-og-andre-farevarsler/vaerfenomener-som-kan-gi-farevarsel-fra-met/is",
      },
      {
        id: SNOW_ID,
        event: "Snø",
        level: "yellow",
        onset: "2026-12-12T23:00:00.000Z",
        ends: "2026-12-13T23:00:00.000Z",
        issued: "2026-12-11T10:52:29.000Z",
        area: "Deler av Agder",
        description:
          "Det er ventet 10-20 cm snø på 24 timer, mest i ytre strøk. På kysten kan nedbøren i perioder komme som sludd.",
        instruction:
          "Lokalt vanskelige kjøreforhold: Beregn ekstra tid til transport og kjøring. Bruk riktige dekk og kjør etter forholdene. Sjekk veimeldinger på vegvesen.no/trafikk. Forsinkelser ved reise: Følg råd og sjekk status fra transportaktører.",
        web: "https://www.met.no/vaer-og-klima/ekstremvaervarsler-og-andre-farevarsler/vaerfenomener-som-kan-gi-farevarsel-fra-met/sno",
      },
    ]);

    for (const language of ["en", "fi", "sv"] as const) {
      const fallback = context({ body: OSLO });
      await metnoWarnings.fetchWarnings(OSLO_COORDINATES, fallback.ctx, language);
      expect(fallback.calls[0]!.url).toBe(
        "https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=59.9139&lon=10.7522&lang=en",
      );
    }
  });

  it("leaves out marine warnings, without asking for their CAP alerts", async () => {
    const { ctx, calls } = context({ body: COASTAL_WATERS });
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, ctx);
    expect(warnings).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each(["Orange", "Red"])("takes the %s warning level from the risk matrix colour", async (colour) => {
    const body = LAND.replace('"riskMatrixColor":"Yellow"', `"riskMatrixColor":"${colour}"`);
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, context({ body }).ctx);
    expect(warnings[0]!.level).toBe(colour.toLowerCase());
  });

  it("drops a cancelled warning", async () => {
    const body = LAND.replace('"type":"Update"', '"type":"Cancel"');
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, context({ body }).ctx);
    expect(warnings).toEqual([]);
  });

  it("leaves out ends when MET Norway sends a null interval end (until further notice)", async () => {
    const body = LAND.replace('"2026-11-27T10:00:00+00:00"', "null");
    const { warnings } = await metnoWarnings.fetchWarnings(COAST, context({ body }).ctx);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toHaveProperty("ends");
  });
});

describe("MET Norway warnings: failures", () => {
  it.each([
    ["an HTML error page", { body: "<html><body>Bad gateway</body></html>" }],
    ["an unknown colour", { body: LAND.replace('"riskMatrixColor":"Yellow"', '"riskMatrixColor":"Purple"') }],
    ["a garbled time", { body: LAND.replace('"2026-11-27T01:00:00+00:00"', '"Friday"') }],
    ["an error status", { status: 503, body: "Service Unavailable" }],
    ["a CAP alert without a sent time", { cap: GALE_CAP.replace(/<sent>.*<\/sent>/, "") }],
    ["a CAP alert that can't be fetched", { cap: () => Promise.reject(new TypeError("fetch failed")) }],
  ])("throws SourceUnavailableError for %s", async (_case, upstream: Upstream) => {
    await expect(metnoWarnings.fetchWarnings(COAST, context(upstream).ctx)).rejects.toMatchObject({
      name: "SourceUnavailableError",
      source: "metno",
    });
  });

  it("throws SourceUnavailableError when MET Norway can't be reached", async () => {
    const ctx: FetchContext = {
      fetch: () => Promise.reject(new TypeError("fetch failed")),
      userAgent: "VindyWeather/0.0 (test@example.com)",
      now: () => RECORDED_AT,
    };
    await expect(metnoWarnings.fetchWarnings(COAST, ctx)).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
