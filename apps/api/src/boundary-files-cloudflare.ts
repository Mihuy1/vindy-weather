import type { BoundaryFileReader } from "@vindy/core";

export interface BoundaryAssets {
  fetch(url: string): Promise<Response>;
}

export function createAssetBoundaryReader(assets: BoundaryAssets): BoundaryFileReader {
  return async (file) => {
    const response = await assets.fetch(`https://assets.invalid/boundaries/${file}`);
    if (!response.ok) throw new Error(`Couldn't read boundary file ${file}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
}
