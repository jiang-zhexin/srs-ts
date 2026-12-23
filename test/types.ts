import { encode, decode, type RuleSet, type HeadlessRule, type InterfaceType } from "@zhexin/srs";
import { createCodec, type Codec } from "@zhexin/srs/core";

const codecFromModule: (mod: WebAssembly.Module) => Codec = createCodec;
void codecFromModule;

const network: InterfaceType = "wifi";
const leaf: HeadlessRule = { network_interface_address: { [network]: ["10.0.0.0/8"] } };
const rules = {
  version: 5,
  rules: [
    {
      type: "logical",
      mode: "and",
      rules: [leaf, { domain_suffix: ["example.org"], port: [443], query_type: [1, "AAAA"] }],
    },
  ],
} as const satisfies RuleSet;
const binary: Uint8Array = encode(rules);
const result: RuleSet = decode(binary);
encode(result);
decode(new ArrayBuffer(2));
decode(Buffer.from(binary));
// @ts-expect-error Unimplemented rule-set version.
encode({ version: 6, rules: [] });
// @ts-expect-error Logical rules need a mode.
encode({ version: 2, rules: [{ type: "logical", rules: [] }] });
// @ts-expect-error Port numbers are not strings.
encode({ version: 2, rules: [{ port: "443" }] });
// @ts-expect-error Input is binary, not base64.
decode("U1JT");
