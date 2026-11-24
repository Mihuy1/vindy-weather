import { afterEach, describe, expect, it, vi } from "vitest";
import { createId } from "./createId.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("createId", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses crypto.randomUUID when the page is a secure context", () => {
    expect(createId()).toMatch(UUID);
  });

  it("still makes unique v4 ids on a plain http page, where randomUUID is missing", () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const a = createId();
    const b = createId();
    expect(a).toMatch(UUID);
    expect(b).toMatch(UUID);
    expect(a).not.toBe(b);
  });
});
