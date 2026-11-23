import type { SourceId } from "./types.ts";

/** The source doesn't cover the requested place. */
export class OutOfCoverageError extends Error {
  override name = "OutOfCoverageError";
  readonly source: SourceId;
  constructor(source: SourceId, message = `${source} doesn't cover this place`) {
    super(message);
    this.source = source;
  }
}

/** The source is down, timed out, or returned something that can't be parsed. */
export class SourceUnavailableError extends Error {
  override name = "SourceUnavailableError";
  readonly source: SourceId;
  constructor(source: SourceId, message = `${source} isn't responding`, options?: { cause?: unknown }) {
    super(message, options);
    this.source = source;
  }
}
