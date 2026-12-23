import { createCodec } from "./core.js";
export type * from "./types.js";

const response = await fetch(new URL("./srs.wasm", import.meta.url));
if (!response.ok) throw new Error(`@zhexin/srs: failed to load srs.wasm (HTTP ${response.status})`);
const module =
  response.headers.get("content-type") === "application/wasm"
    ? await WebAssembly.compileStreaming(response)
    : await WebAssembly.compile(await response.arrayBuffer());
export const { encode, decode } = createCodec(module);
