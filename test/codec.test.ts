import { readFileSync } from "node:fs";

import { encode, decode, type RuleSet } from "@zhexin/srs";
import { createCodec } from "@zhexin/srs/core";
import { expect, test } from "vitest";

const vectors = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url), "utf8")) as {
  cases: { input: RuleSet; base64: string }[];
  adguard: string;
};

for (const [i, { input, base64 }] of vectors.cases.entries()) {
  const expected = Buffer.from(base64, "base64");
  test(`native upstream vector #${i + 1}: v${input.version} -> v${expected[3]}`, () => {
    const before = structuredClone(input);
    const actual = encode(input);
    expect(actual).toBeInstanceOf(Uint8Array);
    expect(input).toEqual(before);
    expect(actual).toEqual(new Uint8Array(expected));
    const decoded = decode(expected);
    expect(decoded.version).toBe(expected[3]);
    expect(decode(encode(decoded))).toEqual(decoded);
  });
}

test("all default fields, scalar/list normalization, IPv4 and IPv6", () => {
  const rule = {
    query_type: ["A", "AAAA"],
    network: ["tcp", "udp"] as const,
    domain: "例子.测试",
    domain_suffix: "example.org",
    domain_keyword: "foo",
    domain_regex: "^localhost$",
    source_ip_cidr: "2001:db8::/32",
    ip_cidr: "10.0.0.0/8",
    source_port: 80,
    source_port_range: "2000:3000",
    port: [80, 443],
    port_range: "2222:3333",
    process_name: "app",
    process_path: "/usr/bin/app",
    process_path_regex: "app$",
    package_name: "org.test",
    package_name_regex: "^org",
    network_type: ["wifi", "other"] as const,
    network_is_expensive: true,
    network_is_constrained: true,
    wifi_ssid: "home",
    wifi_bssid: "00:11:22:33:44:55",
    network_interface_address: { wifi: "192.168.1.0/24" },
    default_interface_address: "fd00::/8",
    invert: true,
  };
  const data = encode({
    version: 5,
    rules: [
      {
        ...rule,
        domain: [rule.domain],
        query_type: [1, 28],
        ip_cidr: ["10.0.0.0/9", "10.128.0.0/9"],
      },
    ],
  });
  expect(decode(data)).toEqual({ version: 5, rules: [rule] });
});

test("empty input rules normalize to an array, and v1 is opt-in", () => {
  for (const version of [1, 2, 3, 4, 5] as const) {
    expect(decode(encode({ version, rules: [] }))).toEqual({
      version: Math.min(2, version),
      rules: [],
    });
  }
});

test("binary views respect byte offsets and outputs do not alias WASM memory", () => {
  const ruleSet: RuleSet = { version: 2, rules: [{ domain_keyword: "test" }] };
  const saved = encode(ruleSet);
  const bytes = Buffer.concat([Buffer.from("prefix"), saved, Buffer.from("suffix")]);
  const large: RuleSet = { version: 2, rules: [{ domain_keyword: "x".repeat(1500000) }] };
  expect(decode(encode(large))).toEqual(large);
  expect(decode(bytes.subarray(6, -6))).toEqual(ruleSet);
  expect(decode(saved)).toEqual(ruleSet);
});

test("invalid input, no silent upgrades or data loss", () => {
  for (const input of [
    null,
    {},
    { version: 6, rules: [] },
    { version: 0, rules: [] },
    { version: 3, rules: [null] },
  ]) {
    expect(() => encode(input as unknown as RuleSet)).toThrow(/@zhexin\/srs/);
  }
  for (const [version, rule] of [
    [4, { package_name_regex: "x" }],
    [3, { default_interface_address: "::1" }],
    [2, { network_is_expensive: true }],
    [5, { ip_cidr: "bad" }],
    [5, { domain_suffix: "" }],
    [5, { port: 65536 }],
    [5, { unknown: "no" }],
    [5, { type: "logical", mode: "xor", rules: [] }],
  ] as const) {
    expect(() => encode({ version, rules: [rule] } as unknown as RuleSet)).toThrow(/@zhexin\/srs/);
  }
  expect(() => decode(Buffer.from(vectors.adguard, "base64"))).toThrow(/AdGuard/);
});

test("only the upstream decoder enforces logical rule depth", () => {
  let nested: Record<string, unknown> = { port: 80 };
  for (let i = 0; i < 101; i++) nested = { type: "logical", mode: "and", rules: [nested] };
  const data = encode({ version: 5, rules: [nested] } as unknown as RuleSet);
  expect(() => decode(data)).toThrow(/logical rule nested too deep/);
});

test("reject invalid magic, bad versions and truncated headers", () => {
  const sample: RuleSet = { version: 2, rules: [{ port: 443 }] };
  const valid = encode(sample);
  for (const input of [
    "text",
    null,
    new Uint8Array(),
    Buffer.from("bad!"),
    Buffer.from("SRS\x00"),
    Buffer.from("SRS\x06"),
    valid.subarray(0, 5),
  ]) {
    expect(() => decode(input as unknown as Uint8Array)).toThrow(/@zhexin\/srs/);
  }
  expect(decode(valid)).toEqual(sample);
});

test("createCodec works with an externally compiled WebAssembly.Module", async () => {
  const bytes = readFileSync(new URL("../dist/srs.wasm", import.meta.url));
  const codec = createCodec(await WebAssembly.compile(bytes));
  const ruleSet: RuleSet = { version: 2, rules: [{ domain: "example.com" }] };
  expect(codec.decode(codec.encode(ruleSet))).toEqual(ruleSet);
});
