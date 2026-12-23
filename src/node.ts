import { readFile } from "node:fs/promises";

import { createCodec } from "./core.js";
export type * from "./types.js";

const bytes = await readFile(new URL("./srs.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes as Buffer<ArrayBuffer>);
export const { encode, decode } = createCodec(module);
