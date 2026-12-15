import type { RadarSourceId, SourceId, WarningsSourceId } from "./types.ts";

export class OutOfCoverageError extends Error {
  override name = "OutOfCoverageError";
  readonly source: SourceId;
  constructor(source: SourceId, message = `${source} doesn't cover this place`) {
    super(message);
    this.source = source;
  }
}

export class SourceUnavailableError extends Error {
  override name = "SourceUnavailableError";
  readonly source: SourceId | WarningsSourceId | RadarSourceId;
  constructor(
    source: SourceId | WarningsSourceId | RadarSourceId,
    message = `${source} isn't responding`,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.source = source;
  }
}

export class NominatimUnavailableError extends Error {
  override name = "NominatimUnavailableError";
  constructor(message = "Nominatim isn't responding", options?: { cause?: unknown }) {
    super(message, options);
  }
}
