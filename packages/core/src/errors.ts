import type { BoundaryDataset } from "./boundaries/format.ts";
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

export class BoundariesUnavailableError extends Error {
  override name = "BoundariesUnavailableError";
  constructor({ id, version }: BoundaryDataset, options?: { cause?: unknown }) {
    super(`The ${id} ${version} boundary files couldn't be used`, options);
  }
}

export class NominatimUnavailableError extends Error {
  override name = "NominatimUnavailableError";
  constructor(message = "Nominatim isn't responding", options?: { cause?: unknown }) {
    super(message, options);
  }
}
