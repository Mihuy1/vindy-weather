import { availableParallelism, constants, setPriority } from "node:os";
import { parseArgs } from "node:util";

export interface CompareOptions {
  fast: boolean;
  workers: number;
  positionals: string[];
}

export function resolveWorkerCount(fast: boolean, cores = availableParallelism()): number {
  if (fast) return Math.min(8, Math.max(1, cores));
  return Math.max(1, Math.min(4, Math.floor(cores / 2)));
}

export function parseCompareArgs(args: string[]): CompareOptions {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      fast: { type: "boolean", default: false },
    },
  });
  return {
    fast: values.fast,
    workers: resolveWorkerCount(values.fast),
    positionals,
  };
}

export function startCompare(options: CompareOptions): void {
  if (!options.fast) {
    try {
      setPriority(0, constants.priority.PRIORITY_LOW);
    } catch {
      console.warn("Could not lower process priority");
    }
  }
  console.log(`Mode: ${options.fast ? "fast" : "gentle"}, threads: ${options.workers}`);
}
