export type RuleSetVersion = 1 | 2 | 3 | 4 | 5;
export type Listable<T> = T | readonly T[];
export type InterfaceType = "wifi" | "cellular" | "ethernet" | "other";

export interface Codec {
  encode(ruleSet: RuleSet): Uint8Array;
  decode(data: Uint8Array | ArrayBuffer): RuleSet;
}

/** The JSON source format, not a tagged local/remote rule-set configuration. */
export interface RuleSet {
  version: RuleSetVersion;
  rules: readonly HeadlessRule[];
}

export type HeadlessRule = DefaultRule | LogicalRule;

export interface LogicalRule {
  type: "logical";
  mode: "and" | "or";
  rules: readonly HeadlessRule[];
  invert?: boolean;
}

export interface DefaultRule {
  type?: "default";
  query_type?: Listable<string | number>;
  network?: Listable<"tcp" | "udp" | "icmp">;
  domain?: Listable<string>;
  domain_suffix?: Listable<string>;
  domain_keyword?: Listable<string>;
  domain_regex?: Listable<string>;
  source_ip_cidr?: Listable<string>;
  ip_cidr?: Listable<string>;
  source_port?: Listable<number>;
  source_port_range?: Listable<string>;
  port?: Listable<number>;
  port_range?: Listable<string>;
  process_name?: Listable<string>;
  process_path?: Listable<string>;
  process_path_regex?: Listable<string>;
  package_name?: Listable<string>;
  /** Requires SRS v5. */
  package_name_regex?: Listable<string>;
  /** Requires SRS v3+. */
  network_type?: Listable<InterfaceType>;
  /** Requires SRS v3+. */
  network_is_expensive?: boolean;
  /** Requires SRS v3+. */
  network_is_constrained?: boolean;
  wifi_ssid?: Listable<string>;
  wifi_bssid?: Listable<string>;
  /** Requires SRS v4+. */
  network_interface_address?: Partial<Record<InterfaceType, Listable<string>>>;
  /** Requires SRS v4+. */
  default_interface_address?: Listable<string>;
  invert?: boolean;
}
