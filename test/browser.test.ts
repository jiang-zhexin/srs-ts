import { readFile } from "node:fs/promises";

import { afterEach, expect, test, vi } from "vitest";

// Exercise both browser loader paths under Node. No requests to external hosts.
afterEach(() => {
  vi.restoreAllMocks();
});

for (const type of [
  "application/wasm",
  "APPLICATION/WASM",
  "application/wasm; charset=utf-8",
  "application/octet-stream",
]) {
  test(`browser entry with ${type}`, async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = input instanceof URL ? input : new URL(String(input));
      expect(url.href).toBe(new URL("../dist/srs.wasm", import.meta.url).href);
      return new Response(await readFile(url), { headers: { "content-type": type } });
    });
    const { encode, decode } = await import(
      /* @vite-ignore */ `../dist/browser.js?mime=${encodeURIComponent(type)}`
    );
    const bytes = encode({ version: 5, rules: [{ domain: "example.com" }] });
    expect(decode(bytes)).toEqual({ version: 2, rules: [{ domain: "example.com" }] });
  });
}
