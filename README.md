# @zhexin/srs

An independent, ESM-only SRS rule-set codec for Node.js and modern browsers. Uses the upstream Go implementation compiled to WebAssembly. No Go toolchain, CLI, temporary files, or remote service is required by consumers.

```sh
npm install @zhexin/srs
```

```ts
import { encode, decode, type RuleSet } from "@zhexin/srs";

const source: RuleSet = {
  version: 5,
  rules: [
    { domain_suffix: ["example.org", "example.net"] },
    {
      type: "logical",
      mode: "and",
      rules: [{ ip_cidr: "10.0.0.0/8" }, { port: [80, 443] }],
    },
  ],
};

const binary = encode(source); // Uint8Array, suitable for writing to a .srs file
const rules = decode(binary); // RuleSet
console.log(rules.version); // 2: no v3+ features were needed
```

## API

```ts
encode(ruleSet: RuleSet): Uint8Array
decode(data: Uint8Array | ArrayBuffer): RuleSet
```

- Pass a JSON-compatible **source rule set**, not a JSON string, a full configuration, or a tagged rule-set reference. `decode` accepts Node `Buffer` and sliced byte views as well. Returned bytes are independent of WebAssembly memory.
- Importing the module asynchronously loads and compiles the bundled `srs.wasm` with top-level `await`. The two functions are synchronous. There is no `init()` call. Errors are thrown. Large inputs can block the calling thread; use a Worker for interactive applications.
- The exported types are `Codec`, `RuleSet`, `RuleSetVersion`, `HeadlessRule`, `DefaultRule`, `LogicalRule`, `InterfaceType`, and `Listable<T>`. See [src/types.ts](src/types.ts) for the fields.
- For lazy loading, custom WASM URLs, or edge runtimes (such as Cloudflare Workers) where top-level `await` or dynamic compilation is undesirable, import `createCodec` from `@zhexin/srs/core` and pass a `WebAssembly.Module`:

```ts
import { createCodec } from "@zhexin/srs/core";
import wasm from "@zhexin/srs/srs.wasm";

const { encode, decode } = createCodec(wasm);
```

### Version selection

`encode` follows the upstream CLI's version downgrade policy, including fields nested in logical rules. For version 2 or higher, the output uses the highest applicable row below. It never upgrades: fields that require a newer version than requested cause an error.

| Required features                                                   | Output version |
| ------------------------------------------------------------------- | -------------- |
| `package_name_regex`                                                | 5              |
| `network_interface_address` or `default_interface_address`          | 4              |
| `network_type`, `network_is_expensive`, or `network_is_constrained` | 3              |
| None of the above                                                   | 2              |

Empty lists and false flags do not require a higher version. **Version 1** has legacy domain suffix encoding and is used only when explicitly requested. `decode` reports the actual version in the file. An older file may be re-encoded at a lower version if it did not need its declared version.

### Format and compatibility

- A round trip preserves the compiled meaning, not necessarily the input text, array order, or bytes. Single-element lists can become scalars, duplicate domains can disappear, CIDRs can merge, and empty fields can be omitted. Empty rule sets decode with `rules: []`.
- Binary AdGuard rule sets cannot be represented in standard rule-set JSON and are rejected rather than silently dropping data. Unsupported versions are rejected.
- The upstream SRS decoder rejects logical rules nested more than 100 levels deep. Available memory depends on the runtime. For untrusted inputs, enforce resource limits in the host application.

## Runtime notes

- Node.js 20+ ESM: the WASM file is read relative to the installed module, **not** the working directory. No `node:wasi` experimental flag is needed.
- Browsers: use an ESM bundler that supports top-level `await` and `new URL('./srs.wasm', import.meta.url)` assets. Serve the emitted asset over HTTP(S) with `application/wasm` for streaming compilation; a byte-buffer fallback handles other MIME types. Your CSP must allow WebAssembly. Test your bundler's asset handling before deployment.
- The binary is also exported at `@zhexin/srs/srs.wasm` for tools that need to copy it, and `@zhexin/srs/core` exports `createCodec(module)` with zero runtime dependencies. The low-level WASM ABI is internal.

## Build and test

Use [Nub](https://nubjs.com) (Node.js 20+) and standard Go **1.27.5**. From a source checkout:

```sh
nub ci
(cd go && GOWORK=off GOOS=wasip1 GOARCH=wasm CGO_ENABLED=0 sh -c 'go mod vendor && go build -mod=vendor -overlay=overlay.json -buildvcs=false -trimpath -buildmode=c-shared -ldflags="-s -w" -o ../dist/srs.wasm .')
nub run build
nub run test
nub pack
```

`go build` compiles with `go/overlay.json` and `go/patches/` so `go/vendor/` stays unmodified. When updating Go dependencies, run `go mod tidy` inside `go/`.

`nub run test` compares WASM output against the native sing-box fixtures in `test/vectors.json`, tests the browser loader with mocked fetch responses, and checks TypeScript usage. No network access is needed to run the tests after building.

## License

GPL-3.0-or-later. This project is independent and is not endorsed by or affiliated with upstream. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for upstream sources, revisions, modifications, and notices.
