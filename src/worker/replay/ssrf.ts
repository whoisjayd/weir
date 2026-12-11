export type SsrfCategory =
  | "invalid"
  | "scheme"
  | "credentials"
  | "hostname"
  | "own-host"
  | "ipv4"
  | "ipv6";

export type SsrfValidationResult =
  | { ok: true; url: URL }
  | { ok: false; reason: string; category: SsrfCategory };

type Ipv4 = readonly [number, number, number, number];

/** Hostname suffixes that only ever resolve on private or local networks. */
const PRIVATE_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "localdomain",
  "home.arpa",
  "lan",
  "intranet",
  "corp",
  "home",
];

function fail(category: SsrfCategory, reason: string): SsrfValidationResult {
  return { ok: false, reason, category };
}

// ---------------------------------------------------------------- IPv4

function isBlockedIpv4([a, b, c]: Ipv4): boolean {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true; // this-net, private, loopback, multicast/reserved/broadcast
  if (a === 100) return b >= 64 && b <= 127; // 100.64.0.0/10 CGNAT
  if (a === 169) return b === 254; // link-local / metadata
  if (a === 172) return b >= 16 && b <= 31; // 172.16.0.0/12
  if (a === 192) {
    if (b === 168) return true; // 192.168.0.0/16
    if (b === 0) return c === 0 || c === 2; // 192.0.0.0/24, 192.0.2.0/24
    return b === 88 && c === 99; // 192.88.99.0/24 6to4 relay anycast
  }
  if (a === 198) {
    if (b === 18 || b === 19) return true; // 198.18.0.0/15 benchmarking
    return b === 51 && c === 100; // 198.51.100.0/24
  }
  return a === 203 && b === 0 && c === 113; // 203.0.113.0/24
}

function parseOctet(token: string): number | null {
  if (!/^\d{1,3}$/.test(token)) return null;
  const n = Number(token);
  return n <= 255 ? n : null;
}

function parseIpv4(host: string): Ipv4 | null {
  const tokens = host.split(".");
  if (tokens.length !== 4) return null;
  const octets = tokens.map(parseOctet);
  if (octets.some((o) => o === null)) return null;
  return octets as unknown as Ipv4;
}

// ---------------------------------------------------------------- IPv6

function parseHexGroups(segment: string): number[] | null {
  if (segment === "") return [];
  const out: number[] = [];
  const tokens = segment.split(":");
  for (const [i, token] of tokens.entries()) {
    if (token.includes(".")) {
      const v4 = i === tokens.length - 1 ? parseIpv4(token) : null;
      if (!v4) return null;
      out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
    } else if (/^[0-9a-f]{1,4}$/i.test(token)) {
      out.push(Number.parseInt(token, 16));
    } else {
      return null;
    }
  }
  return out;
}

/** Parses a bare (unbracketed, zone-less) IPv6 literal into exactly 8 groups. */
function parseIpv6(host: string): number[] | null {
  const halves = host.split("::");
  if (halves.length > 2) return null;
  const left = parseHexGroups(halves[0] ?? "");
  if (!left) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const right = parseHexGroups(halves[1] ?? "");
  if (!right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/** IPv4 address held in the low 32 bits of groups g[6], g[7]. */
function embeddedV4(g: readonly number[], hi: number, lo: number): Ipv4 {
  const x = g[hi] ?? 0;
  const y = g[lo] ?? 0;
  return [x >> 8, x & 0xff, y >> 8, y & 0xff];
}

function prefixIsZero(g: readonly number[], count: number): boolean {
  return g.slice(0, count).every((x) => x === 0);
}

function isBlockedNat64(g: readonly number[]): boolean {
  if (prefixIsZero(g.slice(2), 4)) return isBlockedIpv4(embeddedV4(g, 6, 7)); // 64:ff9b::/96
  return true; // 64:ff9b:1::/48 local-use and the rest of 64:ff9b::/32 is unassigned
}

function isBlockedIpv6(g: readonly number[]): boolean {
  const g0 = g[0] ?? 0;
  const g1 = g[1] ?? 0;
  if (g0 === 0x0064 && g1 === 0xff9b) return isBlockedNat64(g);
  if (g0 < 0x0100) return !isPublicMapped(g); // 0::/8 reserved; only mapped/SIIT public v4 passes
  if (g0 === 0x2002) return isBlockedIpv4(embeddedV4(g, 1, 2)); // 6to4
  if ((g0 & 0xff00) === 0x0100) return true; // 100::/8 reserved: discard-only 100::/64 and dummy 100:0:0:1::/64
  if (g0 === 0x2001) return g1 < 0x0200 || g1 === 0x0db8; // 2001::/23 (incl. Teredo), documentation
  if (g0 === 0x3fff && g1 < 0x1000) return true; // 3fff::/20 documentation
  if (g0 === 0x5f00) return true; // 5f00::/16 SRv6 SIDs
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  return (g0 & 0xff00) === 0xff00; // ff00::/8 multicast
}

/** Within 0::/8 only mapped/SIIT forms with a public embedded IPv4 are tolerated. */
function isPublicMapped(g: readonly number[]): boolean {
  const mapped = prefixIsZero(g, 5) && g[5] === 0xffff;
  const siit = prefixIsZero(g, 4) && g[4] === 0xffff && g[5] === 0;
  return (mapped || siit) && !isBlockedIpv4(embeddedV4(g, 6, 7));
}

// ---------------------------------------------------------------- hostnames

function hasPrivateSuffix(host: string): boolean {
  return PRIVATE_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

function normalizeHost(host: string): string {
  let end = host.length;
  while (end > 0 && host[end - 1] === ".") end--;
  return host.slice(0, end).toLowerCase();
}

function normalizeInstanceHost(instanceHostname: string): string {
  const trimmed = instanceHostname.trim();
  try {
    return normalizeHost(new URL(`http://${trimmed}`).hostname);
  } catch {
    return normalizeHost(trimmed);
  }
}

function checkHostname(
  host: string,
  instanceHostname: string | undefined,
): SsrfValidationResult | null {
  if (instanceHostname && host === normalizeInstanceHost(instanceHostname)) {
    return fail("own-host", "Cannot replay to this Weir instance's own hostname.");
  }
  if (host.startsWith("[")) {
    const groups = host.endsWith("]") ? parseIpv6(host.slice(1, -1)) : null;
    if (!groups || isBlockedIpv6(groups)) {
      return fail("ipv6", "Cannot replay to loopback, private, or reserved IPv6 addresses.");
    }
    return null;
  }
  const v4 = parseIpv4(host);
  if (v4) {
    return isBlockedIpv4(v4)
      ? fail("ipv4", "Cannot replay to loopback, private, or reserved IPv4 addresses.")
      : null;
  }
  if (!host.includes(".") || hasPrivateSuffix(host)) {
    return fail(
      "hostname",
      "Cannot replay to localhost, single-label, or private-network hostnames.",
    );
  }
  return null;
}

// ---------------------------------------------------------------- entry point

export function validateReplayUrl(rawUrl: string, instanceHostname?: string): SsrfValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return fail("invalid", "Invalid target URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return fail("scheme", "Only http and https URLs are allowed.");
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return fail("credentials", "URLs with embedded credentials are not allowed.");
  }
  const host = normalizeHost(parsed.hostname);
  if (!host) return fail("hostname", "Target URL must include a hostname.");
  return checkHostname(host, instanceHostname) ?? { ok: true, url: parsed };
}
