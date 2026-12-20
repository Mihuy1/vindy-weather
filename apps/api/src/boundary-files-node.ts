import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BoundaryFileReader } from "@vindy/core";

export function createLocalBoundaryReader(dir: string): BoundaryFileReader {
  return (file) => readFile(path.join(dir, file));
}
