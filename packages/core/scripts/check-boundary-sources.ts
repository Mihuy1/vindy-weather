import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type BoundaryManifest, type BoundaryPin, parseManifest, releaseTag, sha256 } from "./boundary-releases.ts";

const USER_AGENT = "boundary-source-check/1.0";
const BOT_LOGIN = "github-actions[bot]";
const BOT_START_MARKER = "<!-- boundary-source-check:start -->";
const BOT_END_MARKER = "<!-- boundary-source-check:end -->";
const REQUEST_TIMEOUT_MS = 30_000;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const REPOSITORY_PATTERN = /^[a-z\d]+(?:-[a-z\d]+)*\/(?!\.{1,2}$)[\w.-]+$/i;
const GITLAB_RAW_URL_PATTERN =
  /^https:\/\/gitlab\.com\/api\/v4\/projects\/(\d+)\/repository\/files\/([^/]+)\/raw\?ref=([^&]+)$/;
const GEOCODES_FILE_PATTERN = /^MeteoAlarm_Geocodes_(\d{4}_\d{2}_\d{2})\.json$/;
const ALIASES_FILE_PATTERN = /^MeteoAlarm_Geocodes-Aliases_(\d{4}_\d{2}_\d{2})\.csv$/;
const POSSIBLE_DATA_FILE_PATTERN = /geocode|alias/i;
const SAFE_FILENAME_PATTERN = /^[A-Za-z0-9._-]{1,120}$/;
const COUNTY_NAME_PATTERN = /^[A-Za-z][A-Za-z '.-]{0,40}$/;
const MAX_PAGES = 20;

export type SourceId = "ie-counties" | "meteoalarm-regions";

export interface UnexpectedFile {
  display: string;
  linkable: boolean;
  fingerprintKey: string;
}

export interface MeteoAlarmCheckResult {
  pinnedVersion: string;
  pinnedGeocodes: string;
  pinnedAliases: string;
  newerGeocodes: string[];
  newerAliases: string[];
  modifiedPinned: { file: string; expectedSha256: string; actualSha256: string; url: string }[];
  unexpectedFiles: UnexpectedFile[];
  changed: boolean;
  ref: string;
}

export interface IrelandCheckResult {
  pinnedVersion: string;
  pinnedRetrieved: string;
  added: string[];
  removed: string[];
  changedCounties: string[];
  liveDigest?: string;
  changed: boolean;
  sourceUrl: string;
  baselineUrl: string;
}

export interface SourceCheckReport {
  meteoalarm?: MeteoAlarmCheckResult;
  ireland?: IrelandCheckResult;
  errors: string[];
  bytesDownloaded: number;
}

export interface IssueSyncResult {
  action: "none" | "dry-run" | "skipped" | "created" | "updated";
  issueNumber?: number;
  fingerprints?: Partial<Record<SourceId, string>>;
  title?: string;
  body?: string;
}

export interface CheckDependencies {
  fetch?: typeof globalThis.fetch;
  manifestPath?: string;
  dryRun?: boolean;
  githubToken?: string;
  githubRepository?: string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAllowedUrl(value: string, expectedHost: string, expectedPrefix: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === expectedHost &&
      parsed.port === "" &&
      parsed.pathname.startsWith(expectedPrefix)
    );
  } catch {
    return false;
  }
}

function isValidUnderscoreDate(value: string): boolean {
  if (!/^\d{4}_\d{2}_\d{2}$/.test(value)) return false;
  const iso = value.replaceAll("_", "-");
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
}

function parseLinkRel(header: string | null, rel: string): string | undefined {
  if (!header) return undefined;
  const relPattern = new RegExp(`^rel="${rel}"$`);
  for (const part of header.split(",")) {
    const segments = part.split(";").map((s) => s.trim());
    const urlMatch = /^<([^>]+)>$/.exec(segments[0] ?? "");
    if (urlMatch && segments.slice(1).some((s) => relPattern.test(s))) return urlMatch[1];
  }
  return undefined;
}

function gitlabTreeUrl(projectId: string, ref: string, page: number): string {
  return `https://gitlab.com/api/v4/projects/${projectId}/repository/tree?ref=${encodeURIComponent(ref)}&per_page=100&page=${page}`;
}

function gitlabBlobUrl(ref: string, fileName: string): string {
  return `https://gitlab.com/meteoalarm-pm-group/documents/-/blob/${encodeURIComponent(ref)}/${encodeURIComponent(fileName)}`;
}

function gitlabRawUrl(projectId: string, ref: string, fileName: string): string {
  return `https://gitlab.com/api/v4/projects/${projectId}/repository/files/${encodeURIComponent(fileName)}/raw?ref=${encodeURIComponent(ref)}`;
}

function docsUrl(repository: string, anchor: string): string {
  return `https://github.com/${repository}/blob/main/docs/boundary-tiles.md#${anchor}`;
}

function toUnexpectedFile(name: string): UnexpectedFile {
  if (SAFE_FILENAME_PATTERN.test(name)) {
    return { display: name, linkable: true, fingerprintKey: name };
  }
  return {
    display: "(unexpected filename)",
    linkable: false,
    fingerprintKey: `sha256:${sha256(Buffer.from(name, "utf8"))}`,
  };
}

function parseGitLabSources(pin: BoundaryPin) {
  let projectId: string | undefined;
  let ref: string | undefined;
  let geocodes: { file: string; date: string; sha256: string; url: string } | undefined;
  let aliases: { file: string; date: string; sha256: string; url: string } | undefined;

  for (const source of pin.sources) {
    const match = GITLAB_RAW_URL_PATTERN.exec(source.url);
    if (!match) continue;
    const currentProjectId = match[1]!;
    const file = decodeURIComponent(match[2]!);
    const currentRef = decodeURIComponent(match[3]!);

    const geocodesMatch = GEOCODES_FILE_PATTERN.exec(file);
    if (geocodesMatch && isValidUnderscoreDate(geocodesMatch[1]!)) {
      if (projectId && (projectId !== currentProjectId || ref !== currentRef)) {
        throw new Error("Pinned MeteoAlarm GitLab sources use different projects or refs");
      }
      projectId = currentProjectId;
      ref = currentRef;
      geocodes = { file, date: geocodesMatch[1]!, sha256: source.sha256, url: source.url };
      continue;
    }

    const aliasesMatch = ALIASES_FILE_PATTERN.exec(file);
    if (aliasesMatch && isValidUnderscoreDate(aliasesMatch[1]!)) {
      if (projectId && (projectId !== currentProjectId || ref !== currentRef)) {
        throw new Error("Pinned MeteoAlarm GitLab sources use different projects or refs");
      }
      projectId = currentProjectId;
      ref = currentRef;
      aliases = { file, date: aliasesMatch[1]!, sha256: source.sha256, url: source.url };
    }
  }

  if (!projectId || !ref || !geocodes || !aliases) {
    throw new Error("Could not find pinned MeteoAlarm geocodes and aliases sources in manifest");
  }
  return { projectId, ref, geocodes, aliases };
}

class MeteredFetcher {
  #fetch: typeof globalThis.fetch;
  bytesDownloaded = 0;

  constructor(fetchFn: typeof globalThis.fetch) {
    this.#fetch = fetchFn;
  }

  async #get(url: string, label: string): Promise<{ bytes: Uint8Array; headers: Headers }> {
    const response = await this.#fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${label} failed with HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    this.bytesDownloaded += bytes.byteLength;
    return { bytes, headers: response.headers };
  }

  async getBytes(url: string, label: string): Promise<Uint8Array> {
    return (await this.#get(url, label)).bytes;
  }

  async getText(url: string, label: string): Promise<{ text: string; headers: Headers }> {
    const { bytes, headers } = await this.#get(url, label);
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), headers };
  }

  async head(url: string, label: string): Promise<Headers> {
    const response = await this.#fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${label} failed with HTTP ${response.status}`);
    return response.headers;
  }
}

async function listGitLabTree(
  fetcher: MeteredFetcher,
  projectId: string,
  ref: string,
): Promise<{ name: string; type: string }[]> {
  const entries: { name: string; type: string }[] = [];
  let page = 1;
  let url: string | undefined = gitlabTreeUrl(projectId, ref, page);

  while (url) {
    const { text, headers } = await fetcher.getText(url, `GitLab listing page ${page}`);
    const payload: unknown = JSON.parse(text);
    if (!Array.isArray(payload)) throw new Error("GitLab repository listing was not an array");
    for (const item of payload) {
      if (!isRecord(item) || typeof item.name !== "string" || typeof item.type !== "string") {
        throw new Error("GitLab repository listing contained an invalid entry");
      }
      entries.push({ name: item.name, type: item.type });
    }

    const nextPageHeader = headers.get("x-next-page");
    if (nextPageHeader !== null) {
      const trimmed = nextPageHeader.trim();
      if (!trimmed) break;
      if (!/^\d+$/.test(trimmed)) {
        throw new Error("GitLab repository listing returned an invalid x-next-page header");
      }
      const nextPage = Number(trimmed);
      if (nextPage <= page) throw new Error("GitLab repository listing pagination did not advance");
      if (page >= MAX_PAGES) throw new Error("GitLab repository listing exceeded maximum page limit");
      page = nextPage;
      url = gitlabTreeUrl(projectId, ref, page);
      continue;
    }

    const linkHeader = headers.get("link");
    if (!linkHeader) throw new Error("GitLab repository listing is missing pagination headers");
    const nextLink = parseLinkRel(linkHeader, "next");
    if (nextLink) {
      if (!isAllowedUrl(nextLink, "gitlab.com", "/api/v4/")) {
        throw new Error("GitLab repository listing returned an unexpected next-page URL");
      }
      if (page >= MAX_PAGES) throw new Error("GitLab repository listing exceeded maximum page limit");
      page += 1;
      url = nextLink;
      continue;
    }

    const fallbackLink = parseLinkRel(linkHeader, "last") ?? parseLinkRel(linkHeader, "first");
    if (!fallbackLink || !isAllowedUrl(fallbackLink, "gitlab.com", "/api/v4/")) {
      throw new Error("GitLab repository listing returned invalid pagination headers");
    }
    break;
  }

  if (entries.length === 0) throw new Error("GitLab repository listing was empty");
  return entries;
}

async function checkMeteoAlarm(pin: BoundaryPin, fetcher: MeteredFetcher): Promise<MeteoAlarmCheckResult> {
  const { projectId, ref, geocodes, aliases } = parseGitLabSources(pin);
  const entries = await listGitLabTree(fetcher, projectId, ref);
  const blobs = new Set(entries.filter(({ type }) => type === "blob").map(({ name }) => name));

  if (!blobs.has(geocodes.file)) throw new Error(`Pinned MeteoAlarm file missing from listing: ${geocodes.file}`);
  if (!blobs.has(aliases.file)) throw new Error(`Pinned MeteoAlarm file missing from listing: ${aliases.file}`);

  const newerGeocodes: { file: string; date: string }[] = [];
  const newerAliases: { file: string; date: string }[] = [];
  const unexpectedFiles: UnexpectedFile[] = [];
  for (const name of blobs) {
    const geocodesMatch = GEOCODES_FILE_PATTERN.exec(name);
    if (geocodesMatch) {
      if (!isValidUnderscoreDate(geocodesMatch[1]!)) unexpectedFiles.push(toUnexpectedFile(name));
      else if (geocodesMatch[1]! > geocodes.date) newerGeocodes.push({ file: name, date: geocodesMatch[1]! });
      continue;
    }

    const aliasesMatch = ALIASES_FILE_PATTERN.exec(name);
    if (aliasesMatch) {
      if (!isValidUnderscoreDate(aliasesMatch[1]!)) unexpectedFiles.push(toUnexpectedFile(name));
      else if (aliasesMatch[1]! > aliases.date) newerAliases.push({ file: name, date: aliasesMatch[1]! });
      continue;
    }

    if (POSSIBLE_DATA_FILE_PATTERN.test(name)) {
      unexpectedFiles.push(toUnexpectedFile(name));
    }
  }
  newerGeocodes.sort((a, b) => compareText(a.date, b.date) || compareText(a.file, b.file));
  newerAliases.sort((a, b) => compareText(a.date, b.date) || compareText(a.file, b.file));
  unexpectedFiles.sort((a, b) => compareText(a.fingerprintKey, b.fingerprintKey));

  const modifiedPinned: MeteoAlarmCheckResult["modifiedPinned"] = [];
  for (const pinned of [geocodes, aliases]) {
    const headers = await fetcher.head(pinned.url, `GitLab HEAD ${pinned.file}`);
    const digest = headers.get("x-gitlab-content-sha256")?.trim().toLowerCase() ?? "";
    if (!SHA256_PATTERN.test(digest)) {
      throw new Error(`Missing or invalid x-gitlab-content-sha256 header for ${pinned.file}`);
    }
    if (digest !== pinned.sha256) {
      modifiedPinned.push({
        file: pinned.file,
        expectedSha256: pinned.sha256,
        actualSha256: digest,
        url: gitlabRawUrl(projectId, ref, pinned.file),
      });
    }
  }

  return {
    pinnedVersion: pin.version,
    pinnedGeocodes: geocodes.file,
    pinnedAliases: aliases.file,
    newerGeocodes: newerGeocodes.map(({ file }) => file),
    newerAliases: newerAliases.map(({ file }) => file),
    modifiedPinned,
    unexpectedFiles,
    changed:
      newerGeocodes.length > 0 ||
      newerAliases.length > 0 ||
      modifiedPinned.length > 0 ||
      unexpectedFiles.length > 0,
    ref,
  };
}

function normaliseZero(value: number): number {
  return value === 0 ? 0 : value;
}

function parseRing(rawRing: unknown, label: string): [number, number][] {
  if (!Array.isArray(rawRing) || rawRing.length < 4) throw new Error(`${label} has an invalid ring`);
  const points: [number, number][] = rawRing.map((rawPoint: unknown) => {
    if (!Array.isArray(rawPoint) || rawPoint.length < 2) throw new Error(`${label} has an invalid coordinate`);
    const lon = rawPoint[0];
    const lat = rawPoint[1];
    if (
      typeof lon !== "number" ||
      typeof lat !== "number" ||
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      Math.abs(lon) > 180 ||
      Math.abs(lat) > 90
    ) {
      throw new Error(`${label} has an out-of-range coordinate`);
    }
    return [normaliseZero(lon), normaliseZero(lat)];
  });
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) throw new Error(`${label} has an unclosed ring`);
  return points.slice(0, -1);
}

function bestRotation(points: readonly [number, number][]): string {
  let minLon = Infinity;
  let minLat = Infinity;
  for (const [lon, lat] of points) {
    if (lon < minLon || (lon === minLon && lat < minLat)) {
      minLon = lon;
      minLat = lat;
    }
  }
  let best: string | undefined;
  for (let i = 0; i < points.length; i += 1) {
    const [lon, lat] = points[i]!;
    if (lon !== minLon || lat !== minLat) continue;
    const rotated = [...points.slice(i), ...points.slice(0, i)];
    const serialised = JSON.stringify(rotated);
    if (best === undefined || serialised < best) best = serialised;
  }
  return best!;
}

function canonicalRing(rawRing: unknown, label: string): string {
  const forward = parseRing(rawRing, label);
  const reverse = [...forward].reverse();
  const a = bestRotation(forward);
  const b = bestRotation(reverse);
  return a < b ? a : b;
}

function canonicalGeometry(geometry: unknown, label: string): string {
  if (!isRecord(geometry) || !Array.isArray(geometry.coordinates)) {
    throw new Error(`${label} has an invalid geometry`);
  }
  let rawPolygons: unknown[];
  if (geometry.type === "Polygon") {
    rawPolygons = [geometry.coordinates];
  } else if (geometry.type === "MultiPolygon") {
    rawPolygons = geometry.coordinates;
  } else {
    throw new Error(`${label} has an unsupported geometry type`);
  }
  if (rawPolygons.length === 0) throw new Error(`${label} has an empty geometry`);

  const components = rawPolygons.map((rawPolygon) => {
    if (!Array.isArray(rawPolygon) || rawPolygon.length === 0) {
      throw new Error(`${label} has an empty polygon component`);
    }
    const outer = canonicalRing(rawPolygon[0], label);
    const holes = rawPolygon.slice(1).map((hole) => canonicalRing(hole, label)).sort(compareText);
    return JSON.stringify([outer, holes]);
  });
  components.sort(compareText);
  return JSON.stringify(components);
}

export function normaliseCountyFeatures(text: string, label: string): Map<string, string> {
  const payload: unknown = JSON.parse(text);
  if (!isRecord(payload)) throw new Error(`${label} response is not a JSON object`);
  if (isRecord(payload.error)) throw new Error(`${label} response returned an error payload`);
  if (
    payload.exceededTransferLimit === true ||
    (isRecord(payload.properties) && payload.properties.exceededTransferLimit === true)
  ) {
    throw new Error(`${label} response exceeded transfer limit`);
  }
  if (!Array.isArray(payload.features)) {
    throw new Error(`${label} response is not a GeoJSON FeatureCollection`);
  }
  if (payload.features.length === 0) {
    throw new Error(`${label} response contained no features`);
  }

  const counties = new Map<string, string>();
  for (const feature of payload.features) {
    if (!isRecord(feature) || !isRecord(feature.properties)) {
      throw new Error(`${label} contained an invalid feature`);
    }
    const name = feature.properties.ENGLISH;
    if (typeof name !== "string" || !COUNTY_NAME_PATTERN.test(name)) {
      throw new Error(`${label} contained an invalid county name`);
    }
    if (counties.has(name)) {
      throw new Error(`${label} contained duplicate county ${name}`);
    }
    counties.set(name, canonicalGeometry(feature.geometry, label));
  }
  return counties;
}

async function checkIreland(
  manifest: BoundaryManifest,
  pin: BoundaryPin,
  fetcher: MeteredFetcher,
): Promise<IrelandCheckResult> {
  const source = pin.sources[0]!;
  const baselineUrl = `https://github.com/${manifest.repository}/releases/download/${releaseTag(pin)}/counties.geojson`;
  const baselineBytes = await fetcher.getBytes(baselineUrl, "Ireland baseline release");
  if (sha256(baselineBytes) !== source.sha256) {
    throw new Error("Ireland baseline counties.geojson SHA-256 does not match manifest");
  }
  const baselineText = new TextDecoder("utf-8", { fatal: true }).decode(baselineBytes);
  const { text: liveText } = await fetcher.getText(source.url, "Ireland ArcGIS query");

  const baseline = normaliseCountyFeatures(baselineText, "Ireland baseline");
  const live = normaliseCountyFeatures(liveText, "Ireland live");

  const added: string[] = [];
  const removed: string[] = [];
  const changedCounties: string[] = [];
  for (const name of live.keys()) {
    if (!baseline.has(name)) added.push(name);
    else if (baseline.get(name) !== live.get(name)) changedCounties.push(name);
  }
  for (const name of baseline.keys()) {
    if (!live.has(name)) removed.push(name);
  }
  added.sort(compareText);
  removed.sort(compareText);
  changedCounties.sort(compareText);

  const changed = added.length > 0 || removed.length > 0 || changedCounties.length > 0;
  const liveDigest = changed
    ? sha256(
        Buffer.from(
          JSON.stringify([...live.entries()].sort(([a], [b]) => compareText(a, b))),
          "utf8",
        ),
      )
    : undefined;

  return {
    pinnedVersion: pin.version,
    pinnedRetrieved: source.retrieved,
    added,
    removed,
    changedCounties,
    liveDigest,
    changed,
    sourceUrl: source.url,
    baselineUrl,
  };
}

function sourceFingerprint(report: SourceCheckReport, id: SourceId): string | undefined {
  if (id === "ie-counties" && report.ireland?.changed) {
    const ie = report.ireland;
    return sha256(
      Buffer.from(
        JSON.stringify({
          pinnedVersion: ie.pinnedVersion,
          added: ie.added,
          removed: ie.removed,
          changedCounties: ie.changedCounties,
          liveDigest: ie.liveDigest,
        }),
        "utf8",
      ),
    );
  }
  if (id === "meteoalarm-regions" && report.meteoalarm?.changed) {
    const ma = report.meteoalarm;
    return sha256(
      Buffer.from(
        JSON.stringify({
          pinnedVersion: ma.pinnedVersion,
          newerGeocodes: ma.newerGeocodes,
          newerAliases: ma.newerAliases,
          modifiedPinned: ma.modifiedPinned.map(({ file, expectedSha256, actualSha256 }) => ({
            file,
            expectedSha256,
            actualSha256,
          })),
          unexpectedFiles: ma.unexpectedFiles.map(({ fingerprintKey }) => fingerprintKey),
        }),
        "utf8",
      ),
    );
  }
  return undefined;
}

function sectionStartMarker(id: SourceId): string {
  return `<!-- boundary-source:${id}:start -->`;
}

function sectionEndMarker(id: SourceId): string {
  return `<!-- boundary-source:${id}:end -->`;
}

function sectionFingerprintMarker(id: SourceId, fingerprint: string): string {
  return `<!-- boundary-source-fingerprint:${id}:${fingerprint} -->`;
}

function buildIrelandSection(ie: IrelandCheckResult, fingerprint: string, repository: string): string {
  const lines: string[] = [
    sectionStartMarker("ie-counties"),
    sectionFingerprintMarker("ie-counties", fingerprint),
    "## Irish counties (`ie-counties`)",
    "",
    `Pinned version: \`${ie.pinnedVersion}\` (retrieved ${ie.pinnedRetrieved}).`,
    `Compared normalised county names and geometry against the reviewed [counties.geojson](${ie.baselineUrl}) and the [Tailte Éireann ArcGIS query](${ie.sourceUrl}).`,
    "",
  ];
  if (ie.added.length > 0) lines.push(`- Added counties: ${ie.added.map((c) => `\`${c}\``).join(", ")}`);
  if (ie.removed.length > 0) lines.push(`- Removed counties: ${ie.removed.map((c) => `\`${c}\``).join(", ")}`);
  if (ie.changedCounties.length > 0) {
    lines.push(`- Changed counties: ${ie.changedCounties.map((c) => `\`${c}\``).join(", ")}`);
  }
  lines.push(
    "",
    `Next steps (see [Irish counties](${docsUrl(repository, "irish-counties")}) and [Release a dataset](${docsUrl(repository, "release-a-dataset")})):`,
    "1. Check that the next release tag is unused.",
    "2. Download the new GeoJSON and run `pnpm --filter @vindy/core generate:ie-counties <counties.geojson> <YYYY-MM-DD> <version>`.",
    "3. Review the differences, then run `node packages/core/scripts/compare-ie-counties.ts <counties.geojson>`.",
    "4. Publish the archive and reviewed `counties.geojson` to the GitHub Release, then merge the pin.",
    sectionEndMarker("ie-counties"),
  );
  return lines.join("\n");
}

function buildMeteoAlarmSection(ma: MeteoAlarmCheckResult, fingerprint: string, repository: string): string {
  const lines: string[] = [
    sectionStartMarker("meteoalarm-regions"),
    sectionFingerprintMarker("meteoalarm-regions", fingerprint),
    "## MeteoAlarm regions (`meteoalarm-regions`)",
    "",
    `Pinned version: \`${ma.pinnedVersion}\`.`,
    `Pinned files: \`${ma.pinnedGeocodes}\`, \`${ma.pinnedAliases}\`.`,
    "",
  ];
  if (ma.newerGeocodes.length > 0) {
    const links = ma.newerGeocodes.map((file) => `[\`${file}\`](${gitlabBlobUrl(ma.ref, file)})`);
    lines.push(`- Newer geocodes file(s): ${links.join(", ")}`);
  }
  if (ma.newerAliases.length > 0) {
    const links = ma.newerAliases.map((file) => `[\`${file}\`](${gitlabBlobUrl(ma.ref, file)})`);
    lines.push(`- Newer aliases file(s): ${links.join(", ")}`);
  }
  for (const modified of ma.modifiedPinned) {
    lines.push(
      `- Pinned file changed in place: [\`${modified.file}\`](${modified.url}) (pinned \`${modified.expectedSha256}\`, upstream \`${modified.actualSha256}\`)`,
    );
  }
  if (ma.unexpectedFiles.length > 0) {
    const descriptions = ma.unexpectedFiles.map((file) =>
      file.linkable && SAFE_FILENAME_PATTERN.test(file.display)
        ? `[\`${file.display}\`](${gitlabBlobUrl(ma.ref, file.display)})`
        : `an unrecognised file with disallowed characters (\`${file.fingerprintKey.slice(0, 19)}\`)`,
    );
    lines.push(`- Unexpected geocode or alias file(s): ${descriptions.join(", ")}`);
  }
  lines.push(
    "",
    `Next steps (see [MeteoAlarm regions](${docsUrl(repository, "meteoalarm-regions")}) and [Release a dataset](${docsUrl(repository, "release-a-dataset")})):`,
    "1. Check that the next release tag is unused.",
    "2. Put the new GitLab files (as `geocodes.json` and `aliases.csv`) with the existing OpenStreetMap outlines in one folder.",
    "3. Run `pnpm --filter @vindy/core generate:meteoalarm --source-dir <dir> --retrieved <YYYY-MM-DD> --snapshot <YYYY_MM_DD> --version <version>`.",
    "4. Review any new self-intersections, then run `node packages/core/scripts/compare-meteoalarm.ts <dir>`.",
    "5. Publish the archive and all five source files to the GitHub Release, then merge the pin.",
    sectionEndMarker("meteoalarm-regions"),
  );
  return lines.join("\n");
}

function buildBotBlock(sections: Partial<Record<SourceId, string>>): { title: string; block: string } {
  const orderedIds: SourceId[] = [];
  const renderedSections: string[] = [];
  if (sections["ie-counties"]) {
    orderedIds.push("ie-counties");
    renderedSections.push(sections["ie-counties"]);
  }
  if (sections["meteoalarm-regions"]) {
    orderedIds.push("meteoalarm-regions");
    renderedSections.push(sections["meteoalarm-regions"]);
  }
  const names = orderedIds.map((id) => (id === "ie-counties" ? "Irish counties" : "MeteoAlarm regions"));
  const title = `Boundary source update: ${names.join(" and ")}`;
  const block = [
    BOT_START_MARKER,
    "The weekly boundary source check found upstream changes compared with the versions pinned in `packages/core/src/boundaries/manifest.json`.",
    "",
    renderedSections.join("\n\n"),
    "",
    "OpenStreetMap outlines for Monaco, San Marino and Vatican City are not checked automatically.",
    "",
    "Closing this issue silences these exact upstream states until they change again.",
    BOT_END_MARKER,
  ].join("\n");
  return { title, block };
}

function countOccurrences(text: string, needle: string): number {
  let count = 0;
  let from = 0;
  while (true) {
    const idx = text.indexOf(needle, from);
    if (idx === -1) return count;
    count += 1;
    from = idx + needle.length;
  }
}

function locateBotBlock(
  body: string,
): { state: "valid"; start: number; end: number } | { state: "absent" } | { state: "damaged" } {
  const starts = countOccurrences(body, BOT_START_MARKER);
  const ends = countOccurrences(body, BOT_END_MARKER);
  if (starts === 0 && ends === 0) return { state: "absent" };
  if (starts !== 1 || ends !== 1) return { state: "damaged" };
  const start = body.indexOf(BOT_START_MARKER);
  const endMarkerStart = body.indexOf(BOT_END_MARKER);
  if (endMarkerStart <= start) return { state: "damaged" };
  return { state: "valid", start, end: endMarkerStart + BOT_END_MARKER.length };
}

function parseIssueSources(body: string): Map<SourceId, { fingerprint: string; section: string }> {
  const sources = new Map<SourceId, { fingerprint: string; section: string }>();
  const located = locateBotBlock(body);
  const scope = located.state === "valid" ? body.slice(located.start, located.end) : body;
  for (const id of ["ie-counties", "meteoalarm-regions"] as const) {
    const startMarker = sectionStartMarker(id);
    const endMarker = sectionEndMarker(id);
    const fpPattern = new RegExp(`<!-- boundary-source-fingerprint:${id}:([0-9a-f]{64}) -->`);
    if (countOccurrences(scope, startMarker) === 1 && countOccurrences(scope, endMarker) === 1) {
      const start = scope.indexOf(startMarker);
      const endStart = scope.indexOf(endMarker);
      if (endStart > start) {
        const section = scope.slice(start, endStart + endMarker.length);
        const match = fpPattern.exec(section);
        if (match) sources.set(id, { fingerprint: match[1]!, section });
      }
    }
  }
  return sources;
}

function mergeBotBlock(existingBody: string, newBlock: string): string {
  const located = locateBotBlock(existingBody);
  if (located.state === "damaged") {
    throw new Error("Existing bot issue has damaged update markers; refusing to overwrite it");
  }
  if (located.state === "absent") {
    return existingBody.length > 0 ? `${existingBody}\n\n${newBlock}\n` : `${newBlock}\n`;
  }
  return `${existingBody.slice(0, located.start)}${newBlock}${existingBody.slice(located.end)}`;
}

function buildCurrentContent(
  report: SourceCheckReport,
  repository: string,
): {
  fingerprints: Partial<Record<SourceId, string>>;
  sections: Partial<Record<SourceId, string>>;
} {
  if (!REPOSITORY_PATTERN.test(repository)) throw new Error("Invalid GitHub repository name");
  const fingerprints: Partial<Record<SourceId, string>> = {};
  const sections: Partial<Record<SourceId, string>> = {};
  const ieFp = sourceFingerprint(report, "ie-counties");
  if (ieFp && report.ireland) {
    fingerprints["ie-counties"] = ieFp;
    sections["ie-counties"] = buildIrelandSection(report.ireland, ieFp, repository);
  }
  const maFp = sourceFingerprint(report, "meteoalarm-regions");
  if (maFp && report.meteoalarm) {
    fingerprints["meteoalarm-regions"] = maFp;
    sections["meteoalarm-regions"] = buildMeteoAlarmSection(report.meteoalarm, maFp, repository);
  }
  return { fingerprints, sections };
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": USER_AGENT,
    "Content-Type": "application/json",
  };
}

interface GitHubIssue {
  number: number;
  state: string;
  body: string | null;
  user?: { login?: unknown } | null;
  pull_request?: unknown;
}

interface TrackedIssue {
  number: number;
  state: string;
  body: string;
  sources: Map<SourceId, { fingerprint: string; section: string }>;
}

async function listTrackedIssues(
  fetchFn: typeof globalThis.fetch,
  repository: string,
  token: string,
): Promise<TrackedIssue[]> {
  const tracked: TrackedIssue[] = [];
  let url: string | undefined =
    `https://api.github.com/repos/${repository}/issues?creator=${encodeURIComponent(BOT_LOGIN)}&state=all&per_page=100`;
  let pages = 0;

  while (url) {
    if (!isAllowedUrl(url, "api.github.com", "/")) {
      throw new Error("GitHub issues pagination returned an unexpected URL");
    }
    if (pages >= MAX_PAGES) throw new Error("GitHub issues listing exceeded maximum page limit");
    pages += 1;
    const response = await fetchFn(url, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Listing GitHub issues failed with HTTP ${response.status}`);
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error("GitHub issues response was not an array");

    for (const item of payload as GitHubIssue[]) {
      if (!isRecord(item) || typeof item.number !== "number" || typeof item.state !== "string") {
        throw new Error("GitHub issues response contained an invalid issue");
      }
      if (item.pull_request) continue;
      if (!isRecord(item.user) || item.user.login !== BOT_LOGIN) continue;
      if (typeof item.body !== "string") continue;
      const sources = parseIssueSources(item.body);
      if (!item.body.includes(BOT_START_MARKER) && sources.size === 0) continue;
      tracked.push({ number: item.number, state: item.state, body: item.body, sources });
    }

    url = parseLinkRel(response.headers.get("link"), "next");
  }
  return tracked;
}

async function syncIssue(
  fetchFn: typeof globalThis.fetch,
  repository: string,
  token: string,
  report: SourceCheckReport,
  fingerprints: Partial<Record<SourceId, string>>,
  sections: Partial<Record<SourceId, string>>,
): Promise<IssueSyncResult> {
  if (!REPOSITORY_PATTERN.test(repository)) throw new Error("Invalid GitHub repository name");
  const tracked = await listTrackedIssues(fetchFn, repository, token);
  const changedIds = (Object.keys(fingerprints) as SourceId[]).filter((id) => Boolean(fingerprints[id]));

  const covering = changedIds.map((id) =>
    tracked.find((issue) => issue.sources.get(id)?.fingerprint === fingerprints[id]),
  );
  if (covering.every(Boolean)) {
    const first = covering[0]!;
    const { title, block } = buildBotBlock(sections);
    return { action: "skipped", issueNumber: first.number, fingerprints, title, body: `${block}\n` };
  }

  const open = tracked.filter((issue) => issue.state === "open").sort((a, b) => b.number - a.number)[0];
  if (open) {
    const mergedSections: Partial<Record<SourceId, string>> = { ...sections };
    const mergedFingerprints: Partial<Record<SourceId, string>> = { ...fingerprints };
    const failedIds: SourceId[] = [];
    if (!report.ireland) failedIds.push("ie-counties");
    if (!report.meteoalarm) failedIds.push("meteoalarm-regions");
    for (const id of failedIds) {
      const existing = open.sources.get(id);
      if (existing) {
        mergedSections[id] = existing.section;
        mergedFingerprints[id] = existing.fingerprint;
      }
    }
    const { title, block } = buildBotBlock(mergedSections);
    const body = mergeBotBlock(open.body, block);
    const response = await fetchFn(`https://api.github.com/repos/${repository}/issues/${open.number}`, {
      method: "PATCH",
      headers: githubHeaders(token),
      body: JSON.stringify({ title, body }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Updating GitHub issue #${open.number} failed with HTTP ${response.status}`);
    return { action: "updated", issueNumber: open.number, fingerprints: mergedFingerprints, title, body };
  }

  const { title, block } = buildBotBlock(sections);
  const body = `${block}\n`;
  const response = await fetchFn(`https://api.github.com/repos/${repository}/issues`, {
    method: "POST",
    headers: githubHeaders(token),
    body: JSON.stringify({ title, body }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Creating GitHub issue failed with HTTP ${response.status}`);
  const created: unknown = await response.json();
  const issueNumber = isRecord(created) && typeof created.number === "number" ? created.number : undefined;
  return { action: "created", issueNumber, fingerprints, title, body };
}

export async function runBoundarySourceCheck(deps: CheckDependencies = {}): Promise<{
  report: SourceCheckReport;
  issue: IssueSyncResult;
  exitCode: 0 | 1;
}> {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const manifestPath =
    deps.manifestPath ?? fileURLToPath(new URL("../src/boundaries/manifest.json", import.meta.url));
  const dryRun = deps.dryRun ?? false;
  const manifest = parseManifest(await readFile(manifestPath, "utf8"));
  const fetcher = new MeteredFetcher(fetchFn);

  const report: SourceCheckReport = { errors: [], bytesDownloaded: 0 };

  const iePin = manifest.datasets.find(({ id }) => id === "ie-counties");
  if (!iePin) report.errors.push("ie-counties is missing from manifest");
  else {
    try {
      report.ireland = await checkIreland(manifest, iePin, fetcher);
    } catch (error) {
      report.errors.push(`Ireland check failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const maPin = manifest.datasets.find(({ id }) => id === "meteoalarm-regions");
  if (!maPin) report.errors.push("meteoalarm-regions is missing from manifest");
  else {
    try {
      report.meteoalarm = await checkMeteoAlarm(maPin, fetcher);
    } catch (error) {
      report.errors.push(`MeteoAlarm check failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  report.bytesDownloaded = fetcher.bytesDownloaded;

  const hasChange = Boolean(report.ireland?.changed || report.meteoalarm?.changed);
  let issue: IssueSyncResult = { action: "none" };
  if (hasChange) {
    if (dryRun) {
      const repository = deps.githubRepository || manifest.repository;
      const { fingerprints, sections } = buildCurrentContent(report, repository);
      const { title, block } = buildBotBlock(sections);
      issue = { action: "dry-run", fingerprints, title, body: `${block}\n` };
    } else {
      const token = deps.githubToken;
      const repository = deps.githubRepository;
      if (!token || !repository) {
        report.errors.push("GITHUB_TOKEN and GITHUB_REPOSITORY are required unless --dry-run is set");
      } else {
        try {
          const { fingerprints, sections } = buildCurrentContent(report, repository);
          issue = await syncIssue(fetchFn, repository, token, report, fingerprints, sections);
        } catch (error) {
          report.errors.push(`Issue sync failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }

  return { report, issue, exitCode: report.errors.length > 0 ? 1 : 0 };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    strict: true,
    options: {
      "dry-run": { type: "boolean", default: false },
    },
  });
  const { report, issue, exitCode } = await runBoundarySourceCheck({
    dryRun: values["dry-run"],
    githubToken: process.env.GITHUB_TOKEN,
    githubRepository: process.env.GITHUB_REPOSITORY,
  });

  if (issue.action === "dry-run") {
    console.log(`Dry run: change detected (${formatBytes(report.bytesDownloaded)} downloaded).`);
    console.log(`Title: ${issue.title}\n`);
    console.log(issue.body);
  } else if (issue.action === "created") {
    console.log(`Opened issue #${issue.issueNumber} for boundary source update (${formatBytes(report.bytesDownloaded)} downloaded).`);
  } else if (issue.action === "updated") {
    console.log(`Updated issue #${issue.issueNumber} for boundary source update (${formatBytes(report.bytesDownloaded)} downloaded).`);
  } else if (issue.action === "skipped") {
    console.log(`Issue #${issue.issueNumber} already covers this boundary source state (${formatBytes(report.bytesDownloaded)} downloaded).`);
  } else if (report.errors.length === 0) {
    console.log(
      `Boundary sources unchanged (ie-counties ${report.ireland?.pinnedVersion}, meteoalarm-regions ${report.meteoalarm?.pinnedVersion}; ${formatBytes(report.bytesDownloaded)} downloaded).`,
    );
  }

  for (const error of report.errors) console.error(error);
  process.exitCode = exitCode;
}
