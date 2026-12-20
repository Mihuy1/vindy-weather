import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOCK_TICK_MS } from "./clock.ts";
import { applyUiLanguage } from "./i18n/index.ts";
import { PLACES_KEY, type Place, type StoredPlaces } from "./store/places.ts";
import { FIXTURES, withFmiWarnings, withMetieWarning, type FmiWarningEdit } from "./test/fixtures.ts";
import { renderApp, type RenderAppOptions } from "./test/harness.tsx";

const MINUTE_MS = 60_000;

const OULU: Place = {
  id: "place-oulu",
  name: "Oulu",
  region: "North Ostrobothnia",
  country: "FI",
  countryName: "Finland",
  coordinates: { lat: 65.0121, lon: 25.4651 },
  timeZone: "Europe/Helsinki",
  source: "fmi",
  openMeteoId: "643492",
};

const HELSINKIBREEN: Place = {
  id: "place-helsinkibreen",
  name: "Helsinkibreen",
  region: "Svalbard",
  country: "SJ",
  countryName: "Svalbard & Jan Mayen",
  coordinates: { lat: 78.9558, lon: 16.8351 },
  timeZone: "Arctic/Longyearbyen",
  source: "openmeteo",
  openMeteoId: "2730686",
};

const NEW_YORK: Place = {
  id: "place-new-york",
  name: "New York",
  region: "New York",
  country: "US",
  countryName: "United States",
  coordinates: { lat: 40.7128, lon: -74.006 },
  timeZone: "America/New_York",
  source: "nws",
  openMeteoId: "5128581",
};

const UPPSALA: Place = {
  id: "place-uppsala",
  name: "Uppsala",
  region: "Uppsala",
  country: "SE",
  countryName: "Sweden",
  coordinates: { lat: 59.8586, lon: 17.6389 },
  timeZone: "Europe/Stockholm",
  source: "smhi",
  openMeteoId: "2666199",
};

const JONKOPING: Place = {
  id: "place-jonkoping",
  name: "Jönköping",
  region: "Jönköping",
  country: "SE",
  countryName: "Sweden",
  coordinates: { lat: 57.7826, lon: 14.1618 },
  timeZone: "Europe/Stockholm",
  source: "smhi",
  openMeteoId: "2702979",
};

const OBERSTAUFEN: Place = {
  id: "place-oberstaufen",
  name: "Oberstaufen",
  region: "Bavaria",
  country: "DE",
  countryName: "Germany",
  coordinates: { lat: 47.5557, lon: 10.0224 },
  timeZone: "Europe/Berlin",
  source: "dwd",
  openMeteoId: "2858946",
};

const KARDLA: Place = {
  id: "place-kardla",
  name: "Kärdla",
  region: "Hiiumaa",
  country: "EE",
  countryName: "Estonia",
  coordinates: { lat: 58.9978, lon: 22.7492 },
  timeZone: "Europe/Tallinn",
  source: "openmeteo",
  openMeteoId: "591260",
};

const METEOALARM_KARDLA = {
  now: "2026-12-16T05:00:00Z",
  responses: { openmeteo: FIXTURES.openmeteoKardla },
} satisfies RenderAppOptions;

const VADUZ: Place = {
  id: "place-vaduz",
  name: "Vaduz",
  region: "Vaduz",
  country: "LI",
  countryName: "Liechtenstein",
  coordinates: { lat: 47.141, lon: 9.5215 },
  timeZone: "Europe/Vaduz",
  source: "openmeteo",
  openMeteoId: "3042030",
};

const METEOALARM_VADUZ = {
  now: FIXTURES.openmeteo.meta.recordedAt!,
  responses: {
    meteoalarm: {
      meta: FIXTURES.meteoalarmSwitzerland.meta,
      body: FIXTURES.meteoalarmSwitzerland.body.replace(
        "</feed>",
        `<entry>
  <title>Orange Wind Warning issued for Switzerland - Rhine Valley</title>
  <link href="https://meteoalarm.org?polygon=ch-rhine-1,0,0,0"/>
  <cap:identifier>ch-wind-1</cap:identifier>
  <cap:event>Wind</cap:event>
  <cap:status>Actual</cap:status>
  <cap:message_type>Alert</cap:message_type>
  <cap:sent>2026-11-24T07:00:00Z</cap:sent>
  <cap:onset>2026-11-24T07:00:00Z</cap:onset>
  <cap:expires>2026-11-24T18:00:00Z</cap:expires>
  <cap:areaDesc>Rhine Valley</cap:areaDesc>
  <cap:polygon>47.0,9.4 47.3,9.4 47.3,9.7 47.0,9.7 47.0,9.4</cap:polygon>
</entry>
</feed>`,
      ),
    },
  },
} satisfies RenderAppOptions;

const CORK: Place = {
  id: "place-cork",
  name: "Cork",
  region: "Munster",
  country: "IE",
  countryName: "Ireland",
  coordinates: { lat: 51.8979, lon: -8.4706 },
  timeZone: "Europe/Dublin",
  source: "metno",
  openMeteoId: "2965140",
};

const METIE_HTML_DESCRIPTION =
  "<p>Rainfall accumulations from heavy showers or longer spells of rain</p><p>Possible impacts:</p><ul><li>Localised flooding</li><li>Poor visibility</li><li>Difficult travelling conditions</li></ul>";

const METIE_CORK = {
  now: FIXTURES.metno.meta.recordedAt!,
  responses: {
    metieWarnings: withMetieWarning(FIXTURES.metieWarningsCorkKerry, {
      issued: "2026-11-24T07:40:00Z",
      description: METIE_HTML_DESCRIPTION,
    }),
  },
} satisfies RenderAppOptions;

const DWD_RECORDED_AT = FIXTURES.brightskyWarningsOberstaufen.meta.recordedAt!;
const DWD_OBERSTAUFEN = {
  now: DWD_RECORDED_AT,
  responses: { brightskyWarnings: FIXTURES.brightskyWarningsOberstaufen },
} satisfies RenderAppOptions;

const WIND: FmiWarningEdit = {
  event: "Wind warning",
  level: "orange",
  onset: "2026-11-24T08:00:00+02:00",
  ends: "2026-11-27T06:00:00+02:00",
};

const RAIN: FmiWarningEdit = {
  event: "Rain warning",
  level: "red",
  onset: "2026-11-25T12:00:00+02:00",
  ends: "2026-11-25T20:00:00+02:00",
};

const TRAFFIC: FmiWarningEdit = {
  event: "Traffic weather warning",
  level: "yellow",
  onset: "2026-11-26T06:00:00+02:00",
  ends: "2026-11-26T18:00:00+02:00",
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openPlace(place: Place, options: RenderAppOptions = {}) {
  const app = await renderApp({
    language: "en-GB",
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places: [place], lastViewedPlaceId: place.id } },
  });
  await screen.findByLabelText("Current temperature");
  return app;
}

function withWarnings(...edits: FmiWarningEdit[]): RenderAppOptions["responses"] {
  return { fmiWarnings: withFmiWarnings(FIXTURES.fmiWarnings, edits) };
}

function warningsSection() {
  return screen.findByRole("region", { name: "Warnings" });
}

function strips(section: HTMLElement) {
  return within(section)
    .queryAllByRole("button")
    .filter((button) => button.dataset.warningLevel)
    .map((button) => ({
      level: button.dataset.warningLevel,
      name: document.getElementById(button.getAttribute("aria-labelledby")!)!.textContent,
      when: document.getElementById(button.getAttribute("aria-describedby")!)!.textContent,
    }));
}

async function bringToForeground() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    window.dispatchEvent(new Event("focus"));
  });
}

describe("warning strips", () => {
  it("shows FMI's warnings for a Finnish place, with the event, when it applies and the level in the name", async () => {
    await openPlace(OULU);

    const section = await warningsSection();
    const strip = within(section).getByRole("button", {
      name: "Yellow warning: Traffic weather warning",
      description: "Sat 11:00 – Sun 0:00",
    });
    expect(strip.dataset.warningLevel).toBe("yellow");
    expect(strips(section)).toHaveLength(1);
  });

  it('reads "Now" for an active warning, in the place\'s time zone', async () => {
    await openPlace(OULU, { responses: withWarnings(WIND), timeZone: "America/New_York" });

    const section = await warningsSection();
    expect(
      within(section).getByRole("button", { name: "Orange warning: Wind warning", description: "Now – Fri 6:00" }),
    ).toBeTruthy();
  });

  it('shows two strips, active first, then "+N more warnings" that expands the rest inline from the keyboard', async () => {
    const app = await openPlace(OULU, { responses: withWarnings(TRAFFIC, RAIN, WIND) });

    const section = await warningsSection();
    expect(strips(section)).toEqual([
      { level: "orange", name: "Orange warning: Wind warning", when: "Now – Fri 6:00" },
      { level: "red", name: "Red warning: Rain warning", when: "Wed 12:00 – Wed 20:00" },
    ]);
    const more = within(section).getByRole("button", { name: "+1 more warning" });

    more.focus();
    await app.user.keyboard("{Enter}");

    expect(strips(section).map((strip) => strip.name)).toEqual([
      "Orange warning: Wind warning",
      "Red warning: Rain warning",
      "Yellow warning: Traffic weather warning",
    ]);
    expect(within(section).queryByRole("button", { name: /more warning/ })).toBeNull();
    expect(document.activeElement).toBe(
      within(section).getByRole("button", { name: "Yellow warning: Traffic weather warning" }),
    );
  });

  it("shows nothing and asks for nothing for a country with no national source, even offline", async () => {
    const app = await openPlace(HELSINKIBREEN);
    app.setOffline(true);
    app.clock.advance(61 * MINUTE_MS);
    await bringToForeground();
    await screen.findByRole("alert");

    expect(app.apiCallsTo("/api/warnings")).toEqual([]);
    expect(screen.queryByRole("region", { name: "Warnings" })).toBeNull();
    expect(screen.queryByText(/Warnings unavailable/)).toBeNull();
  });

  it("hides a warning once the clock passes its end, without asking again", async () => {
    const app = await openPlace(OULU, {
      responses: withWarnings({ ...WIND, ends: "2026-11-24T10:05:00+02:00" }, TRAFFIC),
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await app.remount();
    const section = await warningsSection();
    await within(section).findByRole("button", { name: "Orange warning: Wind warning" });
    const calls = app.apiCallsTo("/api/warnings").length;

    app.clock.advance(6 * MINUTE_MS);
    act(() => vi.advanceTimersByTime(CLOCK_TICK_MS));

    expect(strips(section).map((strip) => strip.name)).toEqual(["Yellow warning: Traffic weather warning"]);
    expect(app.apiCallsTo("/api/warnings")).toHaveLength(calls);
  });
});

describe("warnings that can't be loaded", () => {
  it('shows "Warnings unavailable · FMI" when the request fails, with the forecast still shown', async () => {
    const down = { meta: { ...FIXTURES.fmiWarnings.meta, status: 503 }, body: "Service Unavailable" };
    await openPlace(OULU, { responses: { fmiWarnings: down } });

    const section = await warningsSection();
    expect(within(section).getByText("Warnings unavailable · FMI")).toBeTruthy();
    expect(strips(section)).toEqual([]);
    expect(await screen.findByLabelText("Current temperature")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

});

describe("refreshing warnings", () => {
  it("refetches on focus only once older than WARNINGS_MAX_AGE, while the fresh forecast isn't refetched", async () => {
    const app = await openPlace(OULU, { responses: withWarnings(WIND) });
    await warningsSection();
    expect(app.apiCallsTo("/api/warnings")).toHaveLength(1);

    app.clock.advance(9 * MINUTE_MS);
    await bringToForeground();
    expect(app.apiCallsTo("/api/warnings")).toHaveLength(1);

    app.clock.advance(2 * MINUTE_MS);
    await bringToForeground();

    await vi.waitFor(() => expect(app.upstream.callsTo("fmiWarnings")).toHaveLength(2));
    expect(app.apiCallsTo("/api/warnings")).toHaveLength(2);
    expect(app.apiCallsTo("/api/forecast")).toHaveLength(1);
    expect(app.upstream.callsTo("fmi")).toHaveLength(1);
  });

  it("refreshes on focus when a paired MeteoAlarm polygon expires", async () => {
    const body = FIXTURES.meteoalarm.body.replace(/<entry>[\s\S]*?<\/entry>/g, (entry) =>
      entry.includes("<cap:areaDesc>Hiiu county<") && entry.includes("9eb98927-167f-47d5-83b5-2b5680adfd6d,0,0,1")
        ? entry
          .replace("<cap:event>Glazed ice Level 1", "<cap:event>Glazed ice")
          .replace(/<cap:expires>[^<]+/, "<cap:expires>2026-12-16T05:01:00Z") + entry
        : entry,
    );
    const app = await openPlace(KARDLA, {
      ...METEOALARM_KARDLA,
      responses: { ...METEOALARM_KARDLA.responses, meteoalarm: { ...FIXTURES.meteoalarm, body } },
    });
    const section = await warningsSection();
    await within(section).findByRole("button", { name: "Yellow warning: Glazed ice" });

    app.clock.advance(2 * MINUTE_MS);
    await bringToForeground();

    await screen.findByRole("button", { name: "Yellow warning: Glazed ice Level 1" });
    expect(app.upstream.callsTo("meteoalarm")).toHaveLength(2);
  });
});

describe("warning sheet", () => {
  const SMHI_EDITED = { smhiWarnings: FIXTURES.smhiWarningsEdited };

  function sheetTexts(dialog: HTMLElement) {
    return [...dialog.querySelectorAll("h2, h3, p")].map((element) => element.textContent);
  }

  async function openStrip(app: Awaited<ReturnType<typeof openPlace>>, name: string) {
    const strip = within(await warningsSection()).getByRole("button", { name });
    await app.user.click(strip);
    return { strip, dialog: await screen.findByRole("dialog") };
  }

  it("shows FMI's whole warning in its own words, with no \"What to do\" when FMI sends no instruction", async () => {
    const app = await openPlace(OULU);
    app.clock.advance(2 * MINUTE_MS);

    const { dialog } = await openStrip(app, "Yellow warning: Traffic weather warning");

    expect(screen.getByRole("dialog", { name: "Yellow warning Traffic weather warning" })).toBe(dialog);
    expect(within(dialog).getByText("Yellow warning").closest("[data-warning-level]")?.getAttribute("data-warning-level")).toBe(
      "yellow",
    );
    expect(sheetTexts(dialog)).toEqual([
      "Traffic weather warning",
      "Sat 11:00 – Sun 0:00",
      "Oulu",
      "What to expect",
      "Traffic weather warning: From Saturday noon to the night between Saturday and Sunday, probability for bad road conditions is 20% because of freezing drizzle and rising temperature.",
      "Issued Thu 20:07 · checked 2 minutes ago",
    ]);
    expect(within(dialog).getByText("Official · Finland")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "FMI warnings" }).getAttribute("href")).toBe(
      "https://en.ilmatieteenlaitos.fi/warnings",
    );
    expect(within(dialog).queryByText(/smhi\.se/)).toBeNull();
  });

  it('shows "What to do" with the instruction exactly as the source sent it', async () => {
    const app = await openPlace(NEW_YORK);
    const sent = (JSON.parse(FIXTURES.nwsWarnings.body) as { features: { properties: Record<string, string> }[] }).features
      .map((feature) => feature.properties)
      .find((properties) => properties.event === "Wind Advisory")!;

    const { dialog } = await openStrip(app, "Yellow warning: Wind Advisory");

    const texts = sheetTexts(dialog);
    expect(texts.slice(3, 7)).toEqual(["What to expect", sent.description, "What to do", sent.instruction]);
    expect(within(dialog).getByText("Official · United States")).toBeTruthy();
  });

  it("adds SMHI's notice to an SMHI warning", async () => {
    const app = await openPlace(UPPSALA, { responses: SMHI_EDITED });

    const { dialog } = await openStrip(app, "Orange warning: Snow");

    expect(within(dialog).getByText("Times may differ from smhi.se. For real-time warnings, see smhi.se.")).toBeTruthy();
    expect(within(dialog).getByText("Official · Sweden")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "SMHI warnings" }).getAttribute("href")).toBe(
      "https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories",
    );
  });

  it("shows a DWD warning in DWD's own English words, with DWD's source note and the wrapper in the badge", async () => {
    const app = await openPlace(OBERSTAUFEN, DWD_OBERSTAUFEN);
    const sent = (JSON.parse(FIXTURES.brightskyWarningsOberstaufen.body) as { alerts: Record<string, string>[] }).alerts.find(
      (alert) => alert.event_en === "heavy snowfall",
    )!;

    const { dialog } = await openStrip(app, "Red warning: heavy snowfall");

    expect(sheetTexts(dialog)).toEqual([
      "heavy snowfall",
      "Now – Fri 18:00",
      "Gemeinde Oberstaufen",
      "What to expect",
      sent.description_en,
      "What to do",
      sent.instruction_en,
      "Issued Wed 0:07 · checked just now",
      "Source: Deutscher Wetterdienst",
    ]);
    expect(within(dialog).getByText("Official · Germany via Bright Sky")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "DWD warnings" }).getAttribute("href")).toBe(
      "https://www.dwd.de/EN/weather/warnings/warnings_node.html",
    );
  });

  it("shows an Estonian warning without \"What to expect\" or \"What to do\", naming Keskkonnaagentuur via MeteoAlarm, with MeteoAlarm's notice and a link to the full warning", async () => {
    const app = await openPlace(KARDLA, METEOALARM_KARDLA);

    const { dialog } = await openStrip(app, "Yellow warning: Glazed ice Level 1");

    expect(sheetTexts(dialog)).toEqual([
      "Glazed ice Level 1",
      "Now – Wed 8:00",
      "Hiiu county",
      "Issued Wed 3:32 · checked just now",
      "Time delays between this website and the www.meteoalarm.org website are possible. For the most up-to-date awareness information as published by the participating National Meteorological and Hydrological Services, please refer to www.meteoalarm.org.",
    ]);
    expect(within(dialog).getByText("Official · Estonia via MeteoAlarm")).toBeTruthy();
    expect(within(dialog).getByText("Keskkonnaagentuur")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "www.meteoalarm.org" }).getAttribute("href")).toBe(
      "https://www.meteoalarm.org/",
    );
    expect(within(dialog).getByRole("link", { name: "Full warning on MeteoAlarm" }).getAttribute("href")).toBe(
      "https://meteoalarm.org?polygon=9eb98927-167f-47d5-83b5-2b5680adfd6d,0,0,1",
    );
  });

  it("shows MeteoSwiss's warning for a Liechtenstein place with the Liechtenstein via MeteoAlarm badge and attribution", async () => {
    const app = await openPlace(VADUZ, METEOALARM_VADUZ);

    const { dialog } = await openStrip(app, "Orange warning: Wind");

    expect(within(dialog).getByText("Official · Liechtenstein via MeteoAlarm")).toBeTruthy();
    expect(within(dialog).getByText("MeteoSwiss")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "Full warning on MeteoAlarm" }).getAttribute("href")).toBe(
      "https://meteoalarm.org?polygon=ch-rhine-1,0,0,0",
    );

    await app.user.click(within(dialog).getByRole("button", { name: "Close" }));
    const footer = screen.getByRole("article", { name: "Vaduz" }).querySelector("footer")!;
    expect(within(footer).getByRole("link", { name: "MeteoSwiss" }).getAttribute("href")).toBe(
      "https://www.meteoswiss.admin.ch/",
    );
    expect(within(footer).getByRole("link", { name: "MeteoAlarm" }).getAttribute("href")).toBe(
      "https://www.meteoalarm.org/",
    );
    expect(footer.textContent).toContain("Warnings: MeteoSwiss · MeteoAlarm");
  });

  it("shows a Met Éireann warning in Met Éireann's own words as plain text, with every county, its copyright line and a link to met.ie/warnings", async () => {
    const app = await openPlace(CORK, METIE_CORK);

    const { dialog } = await openStrip(app, "Yellow warning: Rain warning for Cork, Kerry");

    expect(sheetTexts(dialog)).toEqual([
      "Rain warning for Cork, Kerry",
      "Now – Tue 10:50",
      "Cork, Kerry",
      "What to expect",
      "Rainfall accumulations from heavy showers or longer spells of rain\n\nPossible impacts:\n\n• Localised flooding\n• Poor visibility\n• Difficult travelling conditions",
      "Issued Tue 7:40 · checked just now",
      "Copyright Met Éireann · Source met.ie",
    ]);
    expect(dialog.textContent).not.toContain("<");
    expect(dialog.textContent).not.toContain("Modified");
    expect(within(dialog).getByText("Official · Ireland")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "Met Éireann warnings" }).getAttribute("href")).toBe(
      "https://www.met.ie/warnings",
    );
  });

  it('reads "Until further notice" for a warning the source issued without an end', async () => {
    const app = await openPlace(JONKOPING, { responses: SMHI_EDITED });

    const section = await warningsSection();
    expect(strips(section)).toEqual([
      { level: "yellow", name: "Yellow warning: Risk for water shortage", when: "Until further notice" },
    ]);

    const { dialog } = await openStrip(app, "Yellow warning: Risk for water shortage");
    expect(sheetTexts(dialog).slice(0, 3)).toEqual(["Risk for water shortage", "Until further notice", "Jönköping County"]);
  });

  it("opens from the keyboard with focus on Close, and Escape or Close takes it back off the history", async () => {
    const app = await openPlace(OULU);
    const strip = within(await warningsSection()).getByRole("button", {
      name: "Yellow warning: Traffic weather warning",
    });
    const before = window.history.state;

    strip.focus();
    await app.user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close" }));

    await app.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(strip);
    expect(window.history.state).toEqual(before);

    await app.user.keyboard("{Enter}");
    await app.user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(strip);
    expect(window.history.state).toEqual(before);
  });
});

async function openPlaces(places: Place[], options: RenderAppOptions = {}) {
  const app = await renderApp({
    language: "en-GB",
    ...options,
    stored: { [PLACES_KEY]: { version: 1, places, lastViewedPlaceId: places[0]!.id } },
  });
  await screen.findAllByLabelText("Current temperature");
  return app;
}

async function openSettings(app: Awaited<ReturnType<typeof renderApp>>) {
  await app.user.click(screen.getByRole("button", { name: "Settings" }));
  await screen.findByRole("heading", { level: 1, name: "Settings" });
}

function pill(name: RegExp) {
  const row = screen.getByRole("button", { name });
  const marker = row.querySelector<HTMLElement>("[data-warning-level]");
  return marker && { level: marker.dataset.warningLevel, text: marker.textContent };
}

describe("places list warning pill", () => {
  it("marks a place with its highest warning level and first warning's event, plus a count of the rest", async () => {
    const app = await openPlaces([OULU, NEW_YORK, HELSINKIBREEN], { responses: withWarnings(TRAFFIC, RAIN, WIND) });
    await warningsSection();
    await vi.waitFor(() => expect(app.upstream.callsTo("nwsWarnings")).toHaveLength(1));

    await openSettings(app);

    expect(pill(/^Oulu/)).toEqual({ level: "red", text: "Red warning: Wind warning +2" });
    expect(screen.getByRole("button", { name: /^Oulu.*Red warning: Wind warning \+2$/ })).toBeTruthy();
    expect(pill(/^New York/)).toEqual({ level: "yellow", text: "Yellow warning: Wind Advisory +1" });
    expect(pill(/^Helsinkibreen/)).toBeNull();
  });

});

describe("warnings attribution", () => {
  const FMI_CREDIT = "Finnish Meteorological Institute, CC BY 4.0";

  it("credits the warnings source in the footer when it differs from the place source", async () => {
    await openPlace({ ...OULU, source: "smhi" }, { responses: withWarnings(WIND) });
    await warningsSection();

    const footer = screen.getByRole("article", { name: "Oulu" }).querySelector("footer")!;
    expect(await within(footer).findByRole("link", { name: FMI_CREDIT })).toBeTruthy();
    expect(within(footer).getByRole("link", { name: "SMHI, CC BY 4.0" })).toBeTruthy();
    expect(footer.textContent).toContain(`Warnings: ${FMI_CREDIT}`);
  });

  it("credits both DWD and Bright Sky for DWD's warnings, one after the other", async () => {
    await openPlace({ ...OBERSTAUFEN, source: "metno" });

    const footer = screen.getByRole("article", { name: "Oberstaufen" }).querySelector("footer")!;
    expect(await within(footer).findByRole("link", { name: "Bright Sky" })).toBeTruthy();
    expect(footer.textContent).toContain("Warnings: Based on data from Deutscher Wetterdienst · Bright Sky");
  });

  it("credits Keskkonnaagentuur and MeteoAlarm for an Estonian place's warnings", async () => {
    await openPlace(KARDLA, METEOALARM_KARDLA);

    const footer = screen.getByRole("article", { name: "Kärdla" }).querySelector("footer")!;
    expect(await within(footer).findByRole("link", { name: "MeteoAlarm" })).toBeTruthy();
    expect(footer.textContent).toContain("Warnings: Keskkonnaagentuur · MeteoAlarm");
  });

  it("credits Met Éireann's copyright line and licence for an Irish place's warnings", async () => {
    await openPlace(CORK, METIE_CORK);

    const footer = screen.getByRole("article", { name: "Cork" }).querySelector("footer")!;
    expect(
      (await within(footer).findByRole("link", { name: "Copyright Met Éireann · Source met.ie" })).getAttribute("href"),
    ).toBe("https://www.met.ie/");
    expect(footer.textContent).toContain(
      "Warnings: Copyright Met Éireann · Source met.ie · CC BY 4.0 · Met Éireann Custom Open Data Licence",
    );
  });
});

describe("warnings in the UI language", () => {
  it("shows FMI's warning strip and sheet in Finnish, and fetches again when the UI language changes", async () => {
    const app = await renderApp({
      language: "fi-FI",
      stored: { [PLACES_KEY]: { version: 3, places: [OULU], lastViewedPlaceId: OULU.id } },
    });
    await screen.findByLabelText("Lämpötila nyt");

    const fiSection = await screen.findByRole("region", { name: "Varoitukset" });
    const fiStrip = within(fiSection).getByRole("button", { name: "Keltainen varoitus: Liikennesää" });
    expect(app.apiCallsTo("/api/warnings").map((url) => new URL(url, "http://vindy.test").searchParams.get("lang"))).toEqual([
      "fi",
    ]);

    await app.user.click(fiStrip);
    const fiDialog = await screen.findByRole("dialog", { name: "Keltainen varoitus Liikennesää" });
    expect([...fiDialog.querySelectorAll("h2, h3, p")].map((element) => element.textContent)).toEqual([
      "Liikennesää",
      "la 11.00 – su 0.00",
      "Oulu",
      "Odotettavissa",
      "Liikennesää: Huonon ajokelin todennäköisyys on 20\u00a0% lauantaipäivästä lauantain ja sunnuntain väliseen yöhön jäätävän tihkusateen ja sään lauhtumisen vuoksi.",
      "Annettu to 20.07 · tarkistettu juuri nyt",
    ]);
    expect(within(fiDialog).getByText("Ilmatieteen laitos")).toBeTruthy();
    expect(within(fiDialog).getByRole("link", { name: "Varoitukset: Ilmatieteen laitos" }).getAttribute("href")).toBe(
      "https://www.ilmatieteenlaitos.fi/varoitukset",
    );

    await app.user.click(within(fiDialog).getByRole("button", { name: "Sulje" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await act(async () => {
      await applyUiLanguage("sv");
    });

    const svSection = await screen.findByRole("region", { name: "Varningar" });
    const svStrip = await within(svSection).findByRole("button", { name: "Gul varning: Trafikvädret" });
    expect(app.apiCallsTo("/api/warnings").map((url) => new URL(url, "http://vindy.test").searchParams.get("lang"))).toEqual([
      "fi",
      "sv",
    ]);
    expect(app.upstream.callsTo("fmiWarnings")).toHaveLength(1);

    await app.user.click(svStrip);
    const svDialog = await screen.findByRole("dialog", { name: "Gul varning Trafikvädret" });
    expect(within(svDialog).getByText("Uleåborg")).toBeTruthy();
    expect(within(svDialog).getByRole("link", { name: "Varningar från FMI" }).getAttribute("href")).toBe(
      "https://sv.ilmatieteenlaitos.fi/varningar",
    );
  });

  it("keeps Met Éireann's warning and copyright line in English in a non-English UI, around translated labels", async () => {
    const app = await renderApp({
      ...METIE_CORK,
      language: "fi-FI",
      stored: { [PLACES_KEY]: { version: 3, places: [CORK], lastViewedPlaceId: CORK.id } },
    });

    const section = await screen.findByRole("region", { name: "Varoitukset" });
    await app.user.click(within(section).getByRole("button", { name: "Keltainen varoitus: Rain warning for Cork, Kerry" }));
    const dialog = await screen.findByRole("dialog", { name: "Keltainen varoitus Rain warning for Cork, Kerry" });
    expect(within(dialog).getByText("Cork, Kerry")).toBeTruthy();
    expect(within(dialog).getByText("Copyright Met Éireann · Source met.ie")).toBeTruthy();
    expect(within(dialog).getByText("Virallinen · Irlanti")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "Varoitukset: Met Éireann" }).getAttribute("href")).toBe(
      "https://www.met.ie/warnings",
    );
  });
});

describe("saved place coordinate precision", () => {
  const OLD_HELSINKI: Place = {
    id: "place-helsinki",
    name: "Helsinki",
    region: "Uusimaa",
    country: "FI",
    countryName: "Finland",
    coordinates: { lat: 60.1695, lon: 24.9355 },
    timeZone: "Europe/Helsinki",
    source: "smhi",
    sourcePicked: true,
    openMeteoId: "658225",
  };

  const HELSINKI_PLACE = {
    meta: FIXTURES.place.pragueFi.meta,
    body: JSON.stringify({
      id: 658225,
      name: "Helsinki",
      latitude: 60.16952,
      longitude: 24.93545,
      country_code: "FI",
      country: "Finland",
      admin1: "Uusimaa",
      timezone: "Europe/Helsinki",
    }),
  };

  it("upgrades an old saved place from its place lookup and uses source precision for feed warnings while keeping 4 decimals for forecasts and point warnings", async () => {
    const app = await openPlaces(
      [OLD_HELSINKI, { ...OBERSTAUFEN, coordinates: { lat: 47.55571, lon: 10.02238 } }],
      {
        responses: {
          ...DWD_OBERSTAUFEN.responses,
          place: (url) => (url.searchParams.get("id") === "658225" ? HELSINKI_PLACE : FIXTURES.place.notFound),
        },
      },
    );

    await vi.waitFor(async () => {
      const stored = (await app.storedPlaces()) as StoredPlaces;
      expect(stored.places[0]!.coordinates).toEqual({ lat: 60.16952, lon: 24.93545 });
    });

    await vi.waitFor(() => {
      expect(app.apiCallsTo("/api/warnings")).toContain("/api/warnings?country=FI&lat=60.16952&lon=24.93545&lang=en");
      expect(app.apiCallsTo("/api/warnings")).toContain("/api/warnings?country=DE&lat=47.5557&lon=10.0224&lang=en");
    });
    expect(app.apiCallsTo("/api/forecast")).toContain(
      "/api/forecast?source=smhi&lat=60.1695&lon=24.9355&tz=Europe%2FHelsinki",
    );
    expect(app.apiCallsTo("/api/forecast").filter((url) => url.includes("60.16952"))).toEqual([]);
  });

  it("keeps a fresh feed warning visible when an upgrade's precise warnings request fails", async () => {
    let resolvePlace!: (fixture: typeof HELSINKI_PLACE) => void;
    const placeResponse = new Promise<typeof HELSINKI_PLACE>((resolve) => {
      resolvePlace = resolve;
    });
    const app = await openPlace(OULU, {
      responses: {
        ...withWarnings(WIND),
        place: () => placeResponse,
      },
    });
    const section = await warningsSection();
    await within(section).findByRole("button", { name: "Orange warning: Wind warning" });

    app.setOffline(true);
    await act(async () => {
      resolvePlace({
        meta: FIXTURES.place.pragueFi.meta,
        body: JSON.stringify({
          id: 643492,
          name: "Oulu",
          latitude: 65.01214,
          longitude: 25.46506,
          country_code: "FI",
          country: "Finland",
          admin1: "North Ostrobothnia",
          timezone: "Europe/Helsinki",
        }),
      });
    });

    await vi.waitFor(() => {
      expect(app.apiCallsTo("/api/warnings")).toContain("/api/warnings?country=FI&lat=65.01214&lon=25.46506&lang=en");
    });
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    const updated = await warningsSection();
    expect(within(updated).getByRole("button", { name: "Orange warning: Wind warning" })).toBeTruthy();
    expect(within(updated).queryByText(/Warnings unavailable/)).toBeNull();
  });
});
