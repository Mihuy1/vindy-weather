import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sha256 } from "./boundary-releases.ts";
import { runBoundarySourceCheck } from "./check-boundary-sources.ts";
import { resolveWorkerCount } from "./compare-options.ts";

const REPO = "example-org/weather";
const PROJECT_ID = "72863924";
const GEOCODES_PINNED = "MeteoAlarm_Geocodes_2026_11_13.json";
const ALIASES_PINNED = "MeteoAlarm_Geocodes-Aliases_2026_11_13.csv";
const IE_SOURCE_URL = "https://services.example/counties/FeatureServer/0/query?f=geojson";
const IE_BASELINE_URL = `https://github.com/${REPO}/releases/download/boundaries-ie-counties_1/counties.geojson`;
const GITLAB_GEOCODES_URL = `https://gitlab.com/api/v4/projects/${PROJECT_ID}/repository/files/${GEOCODES_PINNED}/raw?ref=master`;
const GITLAB_ALIASES_URL = `https://gitlab.com/api/v4/projects/${PROJECT_ID}/repository/files/${ALIASES_PINNED}/raw?ref=master`;
const GEOCODES_SHA = "1".repeat(64);
const ALIASES_SHA = "2".repeat(64);

const SQUARE_A: [number, number][] = [
  [-8, 53],
  [-7, 53],
  [-7, 54],
  [-8, 54],
  [-8, 53],
];
const HOLE_1: [number, number][] = [
  [-7.8, 53.2],
  [-7.6, 53.2],
  [-7.6, 53.4],
  [-7.8, 53.4],
  [-7.8, 53.2],
];
const HOLE_2: [number, number][] = [
  [-7.5, 53.5],
  [-7.2, 53.5],
  [-7.2, 53.8],
  [-7.5, 53.8],
  [-7.5, 53.5],
];
const SQUARE_B: [number, number][] = [
  [-7, 52],
  [-6, 52],
  [-6, 53],
  [-7, 53],
  [-7, 52],
];
const SQUARE_B_CHANGED: [number, number][] = [
  [-7, 52],
  [-5.9, 52],
  [-5.9, 53],
  [-7, 53],
  [-7, 52],
];

const BASELINE_GEOJSON = JSON.stringify({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { ENGLISH: "CLARE", CODE: "EI03" },
      geometry: { type: "MultiPolygon", coordinates: [[SQUARE_A, HOLE_1, HOLE_2], [SQUARE_B]] },
    },
    {
      type: "Feature",
      properties: { ENGLISH: "CORK", CODE: "EI04" },
      geometry: { type: "Polygon", coordinates: [SQUARE_B] },
    },
  ],
});

const CHANGED_IE_GEOJSON = JSON.stringify({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { ENGLISH: "CLARE" },
      geometry: { type: "MultiPolygon", coordinates: [[SQUARE_A, HOLE_1, HOLE_2], [SQUARE_B]] },
    },
    {
      type: "Feature",
      properties: { ENGLISH: "CORK" },
      geometry: { type: "Polygon", coordinates: [SQUARE_B_CHANGED] },
    },
  ],
});

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function writeTempManifest(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "vindy-boundary-check-"));
  tempDirs.push(dir);
  const manifestPath = path.join(dir, "manifest.json");
  await writeFile(
    manifestPath,
    JSON.stringify({
      repository: REPO,
      datasets: [
        {
          id: "ie-counties",
          version: "1",
          sha256: "a".repeat(64),
          sources: [
            {
              url: IE_SOURCE_URL,
              retrieved: "2026-12-20",
              sha256: sha256(Buffer.from(BASELINE_GEOJSON, "utf8")),
            },
          ],
        },
        {
          id: "meteoalarm-regions",
          version: "1",
          sha256: "b".repeat(64),
          sources: [
            { url: GITLAB_GEOCODES_URL, retrieved: "2026-12-20", sha256: GEOCODES_SHA },
            { url: GITLAB_ALIASES_URL, retrieved: "2026-12-20", sha256: ALIASES_SHA },
            { url: "https://polygons.openstreetmap.fr/get_geojson.py?id=1124039&params=0", retrieved: "2026-12-20", sha256: "c".repeat(64) },
          ],
        },
      ],
    }),
  );
  return manifestPath;
}

interface FakeIssue {
  number: number;
  state: "open" | "closed";
  title: string;
  body: string;
  user?: { login: string };
}

interface FakeWorld {
  liveIe?: string;
  treePages?: { name: string; type: string }[][];
  treeRawBody?: string;
  treeStatus?: number;
  omitTreePaginationHeaders?: boolean;
  geocodesSha?: string | null;
  aliasesSha?: string | null;
  issues?: FakeIssue[];
  paginateIssuesViaRepositoriesId?: boolean;
}

function makeFetch(world: FakeWorld = {}) {
  const issues: FakeIssue[] = world.issues
    ? world.issues.map((i) => ({ user: { login: "github-actions[bot]" }, ...i }))
    : [];
  const requests: { method: string; url: string; userAgent: string | null }[] = [];
  const treePages = world.treePages ?? [
    [
      { name: "MeteoAlarm_Geocodes_2025_08_12.json", type: "blob" },
      { name: GEOCODES_PINNED, type: "blob" },
      { name: ALIASES_PINNED, type: "blob" },
    ],
  ];

  const fetchFn: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    requests.push({ method, url, userAgent: headers.get("user-agent") });

    if (url === IE_BASELINE_URL) {
      return new Response(BASELINE_GEOJSON, { status: 200 });
    }
    if (url === IE_SOURCE_URL) {
      return new Response(world.liveIe ?? BASELINE_GEOJSON, { status: 200 });
    }
    if (url.includes(`/projects/${PROJECT_ID}/repository/tree`)) {
      if (world.treeStatus && world.treeStatus !== 200) return new Response("error", { status: world.treeStatus });
      if (world.treeRawBody !== undefined) {
        return new Response(world.treeRawBody, { status: 200, headers: { "x-next-page": "" } });
      }
      const page = Number(new URL(url).searchParams.get("page") ?? "1");
      const items = treePages[page - 1] ?? [];
      const resHeaders = new Headers();
      if (!world.omitTreePaginationHeaders) {
        resHeaders.set("x-next-page", page < treePages.length ? String(page + 1) : "");
      }
      return new Response(JSON.stringify(items), { status: 200, headers: resHeaders });
    }
    if (url === GITLAB_GEOCODES_URL && method === "HEAD") {
      const digest = world.geocodesSha === undefined ? GEOCODES_SHA : world.geocodesSha;
      const resHeaders = new Headers();
      if (digest !== null) resHeaders.set("x-gitlab-content-sha256", digest);
      return new Response(null, { status: 200, headers: resHeaders });
    }
    if (url === GITLAB_ALIASES_URL && method === "HEAD") {
      const digest = world.aliasesSha === undefined ? ALIASES_SHA : world.aliasesSha;
      const resHeaders = new Headers();
      if (digest !== null) resHeaders.set("x-gitlab-content-sha256", digest);
      return new Response(null, { status: 200, headers: resHeaders });
    }
    if (
      url.startsWith(`https://api.github.com/repos/${REPO}/issues`) ||
      url.startsWith("https://api.github.com/repositories/123/issues")
    ) {
      if (method === "GET") {
        if (world.paginateIssuesViaRepositoriesId && url.startsWith(`https://api.github.com/repos/${REPO}/issues`)) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { link: `<https://api.github.com/repositories/123/issues?page=2>; rel="next"` },
          });
        }
        return new Response(JSON.stringify(issues), { status: 200 });
      }
      if (method === "POST") {
        const payload = JSON.parse(String(init?.body)) as { title: string; body: string };
        const created: FakeIssue = {
          number: issues.length + 1,
          state: "open",
          user: { login: "github-actions[bot]" },
          ...payload,
        };
        issues.push(created);
        return new Response(JSON.stringify(created), { status: 201 });
      }
    }
    return new Response(`unexpected ${method} ${url}`, { status: 500 });
  };

  return { fetchFn, requests, issues };
}

function rotate<T>(ring: T[], offset: number): T[] {
  const open = ring.slice(0, -1);
  const rotated = [...open.slice(offset), ...open.slice(0, offset)];
  return [...rotated, rotated[0]!];
}

describe("boundary source check", () => {
  it("succeeds quietly when both sources match and uses a generic User-Agent", async () => {
    const manifestPath = await writeTempManifest();
    const { fetchFn, requests } = makeFetch();

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.issues).toEqual([]);
    expect(result.report.errors).toEqual([]);
    expect(requests.some((r) => r.url.includes("api.github.com"))).toBe(false);
    expect(requests.every((r) => r.userAgent && !/vindy|@/i.test(r.userAgent))).toBe(true);
  });

  it("ignores reordered Irish features, properties, components, holes, ring rotation and winding", async () => {
    const manifestPath = await writeTempManifest();
    const reordered = JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { CODE: "EI04", ENGLISH: "CORK" },
          geometry: { type: "MultiPolygon", coordinates: [[rotate([...SQUARE_B].reverse(), 2)]] },
        },
        {
          type: "Feature",
          properties: { CODE: "EI03", ENGLISH: "CLARE" },
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [SQUARE_B],
              [rotate([...SQUARE_A].reverse(), 1), rotate(HOLE_2, 2), [...HOLE_1].reverse()],
            ],
          },
        },
      ],
    });
    const { fetchFn } = makeFetch({ liveIe: reordered });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.report.ireland?.changed).toBe(false);
    expect(result.issues).toEqual([]);
  });

  it("detects newer MeteoAlarm geocodes across paginated listings with absolute doc links", async () => {
    const manifestPath = await writeTempManifest();
    const { fetchFn, issues } = makeFetch({
      treePages: [
        [
          { name: "MeteoAlarm_Geocodes_2026_02_20.json", type: "blob" },
          { name: GEOCODES_PINNED, type: "blob" },
        ],
        [
          { name: ALIASES_PINNED, type: "blob" },
          { name: "MeteoAlarm_Geocodes_2027_01_15.json", type: "blob" },
        ],
      ],
    });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.issues[0]?.action).toBe("created");
    expect(issues[0]!.body).toContain("MeteoAlarm_Geocodes_2027_01_15.json");
    expect(issues[0]!.body).not.toContain("MeteoAlarm_Geocodes_2026_02_20.json");
    expect(issues[0]!.body).toContain(`https://github.com/${REPO}/blob/main/docs/boundary-tiles.md#meteoalarm-regions`);
  });

  it("triggers on newer aliases alone", async () => {
    const manifestPath = await writeTempManifest();
    const { fetchFn, issues } = makeFetch({
      treePages: [
        [
          { name: GEOCODES_PINNED, type: "blob" },
          { name: ALIASES_PINNED, type: "blob" },
          { name: "MeteoAlarm_Geocodes-Aliases_2027_01_20.csv", type: "blob" },
        ],
      ],
    });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.issues[0]?.action).toBe("created");
    expect(issues[0]!.body).toContain("MeteoAlarm_Geocodes-Aliases_2027_01_20.csv");
  });

  it("triggers when a pinned MeteoAlarm file changes in place", async () => {
    const manifestPath = await writeTempManifest();
    const { fetchFn, issues } = makeFetch({ aliasesSha: "9".repeat(64) });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.issues[0]?.action).toBe("created");
    expect(issues[0]!.body).toContain(ALIASES_PINNED);
    expect(issues[0]!.body).toContain("9".repeat(64));
  });

  it("reports unexpected MeteoAlarm filenames without echoing unsafe names raw", async () => {
    const manifestPath = await writeTempManifest();
    const unsafeName = "MeteoAlarm_Geocodes [inject](https://evil.example).geojson";
    const { fetchFn, issues } = makeFetch({
      treePages: [
        [
          { name: GEOCODES_PINNED, type: "blob" },
          { name: ALIASES_PINNED, type: "blob" },
          { name: "MeteoAlarm_Geocodes_v2.geojson", type: "blob" },
          { name: unsafeName, type: "blob" },
        ],
      ],
    });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.issues[0]?.action).toBe("created");
    expect(issues[0]!.body).toContain("MeteoAlarm_Geocodes_v2.geojson");
    expect(issues[0]!.body).toContain("disallowed characters");
    expect(issues[0]!.body).not.toContain("evil.example");
  });

  it("fails without opening an issue on truncated ArcGIS data or status-200 error payload", async () => {
    const manifestPath = await writeTempManifest();
    const cases = [
      JSON.stringify({
        type: "FeatureCollection",
        properties: { exceededTransferLimit: true },
        features: JSON.parse(BASELINE_GEOJSON).features,
      }),
      JSON.stringify({ error: { code: 500, message: "boom" } }),
    ];

    for (const liveIe of cases) {
      const { fetchFn, issues } = makeFetch({ liveIe });
      const result = await runBoundarySourceCheck({
        fetch: fetchFn,
        manifestPath,
        githubToken: "token",
        githubRepository: REPO,
      });
      expect(result.exitCode).toBe(1);
      expect(result.issues).toEqual([]);
      expect(issues).toHaveLength(0);
    }
  });

  it("fails on missing GitLab pagination headers, HTML response, missing pinned file or missing hash header", async () => {
    const manifestPath = await writeTempManifest();
    const cases: FakeWorld[] = [
      { omitTreePaginationHeaders: true },
      { treeRawBody: "<html><body>down</body></html>" },
      { treePages: [[{ name: ALIASES_PINNED, type: "blob" }]] },
      { geocodesSha: null },
    ];

    for (const world of cases) {
      const { fetchFn } = makeFetch(world);
      const result = await runBoundarySourceCheck({
        fetch: fetchFn,
        manifestPath,
        githubToken: "token",
        githubRepository: REPO,
      });
      expect(result.exitCode).toBe(1);
      expect(result.report.errors.length).toBeGreaterThan(0);
    }
  });

  it("opens two separate issues when both sources change", async () => {
    const manifestPath = await writeTempManifest();
    const { fetchFn, issues } = makeFetch({
      liveIe: CHANGED_IE_GEOJSON,
      treePages: [
        [
          { name: GEOCODES_PINNED, type: "blob" },
          { name: ALIASES_PINNED, type: "blob" },
          { name: "MeteoAlarm_Geocodes_2027_02_01.json", type: "blob" },
        ],
      ],
    });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(0);
    expect(result.issues.map((i) => ({ source: i.source, action: i.action }))).toEqual([
      { source: "ie-counties", action: "created" },
      { source: "meteoalarm-regions", action: "created" },
    ]);
    expect(issues).toHaveLength(2);
    expect(issues[0]!.title).toBe("Boundary source update: Irish counties");
    expect(issues[1]!.title).toBe("Boundary source update: MeteoAlarm regions");
  });

  it("skips a source covered by an open or closed bot issue while opening the other", async () => {
    const manifestPath = await writeTempManifest();
    const world: FakeWorld = {
      liveIe: CHANGED_IE_GEOJSON,
      treePages: [
        [
          { name: GEOCODES_PINNED, type: "blob" },
          { name: ALIASES_PINNED, type: "blob" },
          { name: "MeteoAlarm_Geocodes_2027_02_01.json", type: "blob" },
        ],
      ],
    };
    const dryRun = await runBoundarySourceCheck({
      fetch: makeFetch(world).fetchFn,
      manifestPath,
      dryRun: true,
    });
    const ieIssue = dryRun.issues.find((i) => i.source === "ie-counties")!;

    for (const state of ["open", "closed"] as const) {
      const { fetchFn, issues } = makeFetch({
        ...world,
        paginateIssuesViaRepositoriesId: true,
        issues: [{ number: 7, state, title: ieIssue.title, body: ieIssue.body }],
      });
      const result = await runBoundarySourceCheck({
        fetch: fetchFn,
        manifestPath,
        githubToken: "token",
        githubRepository: REPO,
      });

      expect(result.exitCode).toBe(0);
      expect(result.issues.find((i) => i.source === "ie-counties")).toMatchObject({
        action: "skipped",
        issueNumber: 7,
      });
      expect(result.issues.find((i) => i.source === "meteoalarm-regions")?.action).toBe("created");
      expect(issues).toHaveLength(2);
    }
  });

  it("ignores non-bot issues with the same fingerprint and queries only bot-authored issues", async () => {
    const manifestPath = await writeTempManifest();
    const world: FakeWorld = {
      treePages: [
        [
          { name: GEOCODES_PINNED, type: "blob" },
          { name: ALIASES_PINNED, type: "blob" },
          { name: "MeteoAlarm_Geocodes_2027_02_01.json", type: "blob" },
        ],
      ],
    };
    const dryRun = await runBoundarySourceCheck({ fetch: makeFetch(world).fetchFn, manifestPath, dryRun: true });
    const spoofed = makeFetch({
      ...world,
      issues: [
        {
          number: 5,
          state: "closed",
          title: "Spoof",
          body: dryRun.issues[0]!.body,
          user: { login: "someone-else" },
        },
      ],
    });

    const result = await runBoundarySourceCheck({
      fetch: spoofed.fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.issues[0]?.action).toBe("created");
    expect(spoofed.issues).toHaveLength(2);
    expect(
      spoofed.requests.some((r) => r.method === "GET" && r.url.includes("creator=github-actions%5Bbot%5D")),
    ).toBe(true);
  });

  it("reports a changed source when the other fails, then exits non-zero", async () => {
    const manifestPath = await writeTempManifest();
    const { fetchFn, issues } = makeFetch({ liveIe: CHANGED_IE_GEOJSON, treeStatus: 503 });

    const result = await runBoundarySourceCheck({
      fetch: fetchFn,
      manifestPath,
      githubToken: "token",
      githubRepository: REPO,
    });

    expect(result.exitCode).toBe(1);
    expect(result.report.errors).toHaveLength(1);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ source: "ie-counties", action: "created" });
    expect(issues[0]!.body).toContain("CORK");
  });

  it("caps gentle mode at four threads and half the cores, and fast mode at eight", () => {
    expect(resolveWorkerCount(false, 1)).toBe(1);
    expect(resolveWorkerCount(false, 3)).toBe(1);
    expect(resolveWorkerCount(false, 6)).toBe(3);
    expect(resolveWorkerCount(false, 12)).toBe(4);
    expect(resolveWorkerCount(true, 12)).toBe(8);
    expect(resolveWorkerCount(true, 4)).toBe(4);
  });
});
