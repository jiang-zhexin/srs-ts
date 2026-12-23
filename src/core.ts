import type { Codec, RuleSet } from "./types.js";
export type * from "./types.js";

interface Bridge {
  memory: WebAssembly.Memory;
  _initialize(): void;
  reserve(size: number): number;
  convert(mode: number): number;
  result(): number;
  release(): void;
}

const EBADF = 8;
const ENOSYS = 52;
const STDERR_LIMIT = 4096;

function instantiate(module: WebAssembly.Module): { bridge: Bridge; drainStderr(): string } {
  let memory!: WebAssembly.Memory;
  const stderrChunks: Uint8Array[] = [];
  let stderrBytes = 0;

  const view = () => new DataView(memory.buffer);
  const drainStderr = () => {
    if (stderrBytes === 0) return "";
    const out = new Uint8Array(stderrBytes);
    let offset = 0;
    for (const chunk of stderrChunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    stderrChunks.length = 0;
    stderrBytes = 0;
    return new TextDecoder().decode(out).trim();
  };

  // Minimal in-memory WASI preview1 shim: no filesystem, env, or argv.
  const syscalls: Record<string, (...args: number[]) => number> = {
    args_get: () => 0,
    args_sizes_get: (argc, bufSize) => {
      const dv = view();
      dv.setUint32(argc, 0, true);
      dv.setUint32(bufSize, 0, true);
      return 0;
    },
    environ_get: () => 0,
    environ_sizes_get: (count, bufSize) => {
      const dv = view();
      dv.setUint32(count, 0, true);
      dv.setUint32(bufSize, 0, true);
      return 0;
    },
    clock_time_get: (id, _precision, out) => {
      const ns =
        id === 0
          ? BigInt(Date.now()) * 1_000_000n
          : BigInt(Math.trunc(performance.now() * 1_000_000));
      view().setBigUint64(out, ns, true);
      return 0;
    },
    random_get: (buf, len) => {
      const bytes = new Uint8Array(memory.buffer, buf, len);
      for (let offset = 0; offset < len; offset += 65536) {
        crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + 65536, len)));
      }
      return 0;
    },
    fd_fdstat_get: (fd, stat) => {
      if (fd > 2) return EBADF;
      const bytes = new Uint8Array(memory.buffer, stat, 24);
      bytes.fill(0);
      bytes[0] = 2; // character device
      return 0;
    },
    fd_fdstat_set_flags: (fd) => (fd <= 2 ? 0 : EBADF),
    fd_prestat_get: () => EBADF,
    fd_prestat_dir_name: () => EBADF,
    fd_close: (fd) => (fd <= 2 ? 0 : EBADF),
    fd_read: (_fd, _iovs, _iovsLen, nread) => {
      view().setUint32(nread, 0, true);
      return 0;
    },
    fd_write: (fd, iovs, iovsLen, nwritten) => {
      const dv = view();
      let total = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv.getUint32(iovs + i * 8, true);
        const len = dv.getUint32(iovs + i * 8 + 4, true);
        total += len;
        if (fd === 2 && len > 0 && stderrBytes < STDERR_LIMIT) {
          const take = Math.min(len, STDERR_LIMIT - stderrBytes);
          stderrChunks.push(new Uint8Array(memory.buffer, ptr, take).slice());
          stderrBytes += take;
        }
      }
      dv.setUint32(nwritten, total, true);
      return 0;
    },
    path_open: () => EBADF,
    path_filestat_get: () => EBADF,
    poll_oneoff: () => ENOSYS,
    sched_yield: () => 0,
    proc_exit: (code) => {
      const details = drainStderr();
      throw new Error(details ? `proc_exit(${code}): ${details}` : `proc_exit(${code})`);
    },
  };

  const wasiImport = new Proxy(syscalls, {
    get: (target, prop) =>
      typeof prop === "string" && prop in target ? target[prop] : () => ENOSYS,
  });

  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasiImport });
  const bridge = instance.exports as unknown as Bridge;
  memory = bridge.memory;
  bridge._initialize();
  return { bridge, drainStderr };
}

export function createCodec(module: WebAssembly.Module): Codec {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let runtime: ReturnType<typeof instantiate> | undefined;

  function convert(bytes: Uint8Array, mode: 0 | 1): Uint8Array {
    const active = (runtime ??= instantiate(module));
    const wasm = active.bridge;
    let size: number;
    let result: Uint8Array;
    try {
      const pointer = wasm.reserve(bytes.byteLength);
      new Uint8Array(wasm.memory.buffer, pointer, bytes.byteLength).set(bytes);
      size = wasm.convert(mode);
      const output = wasm.result();
      // Growing memory may detach earlier views. Copy before Go releases it.
      result = new Uint8Array(wasm.memory.buffer, output, Math.abs(size)).slice();
      wasm.release();
    } catch (cause) {
      // A trap (including an exhausted WASM heap) invalidates the Go runtime.
      const details = active.drainStderr();
      runtime = undefined;
      throw new Error(
        details
          ? `@zhexin/srs: WASM execution failed: ${details}`
          : "@zhexin/srs: WASM execution failed",
        {
          cause,
        },
      );
    }
    if (size < 0) throw new Error(`@zhexin/srs: ${decoder.decode(result)}`);
    return result;
  }

  /** Compile JSON rules, automatically downgrading like the upstream CLI. */
  function encode(ruleSet: RuleSet): Uint8Array {
    return convert(encoder.encode(JSON.stringify(ruleSet)), 0);
  }

  /** Decompile a binary SRS file, recovering domains and IP prefixes. */
  function decode(data: Uint8Array | ArrayBuffer): RuleSet {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    if (!(bytes instanceof Uint8Array))
      throw new TypeError("@zhexin/srs: expected Uint8Array or ArrayBuffer");
    const value: RuleSet = JSON.parse(decoder.decode(convert(bytes, 1)));
    // Upstream omits the rules property for an empty rule set.
    value.rules ??= [];
    return value;
  }

  return { encode, decode };
}
