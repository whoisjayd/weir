import { describe, expect, it } from "vitest";
import { type SsrfCategory, validateReplayUrl } from "../../src/worker/replay/ssrf";

// "rejected" means blocked, in whichever category the Node version reports.
type Expected = "ok" | "rejected" | SsrfCategory;
type Row = readonly [input: string, expected: Expected, note: string];

const SELF = "weir.example.dev";

/** Builds blocked/allowed rows for an IPv4 CIDR-ish range from its first and last address. */
function ipv4Range(first: string, last: string, before: string, after: string): Row[] {
  return [
    [`http://${first}/`, "ipv4", `first of ${first}..${last}`],
    [`http://${last}/`, "ipv4", `last of ${first}..${last}`],
    [`http://${before}/`, "ok", `just below ${first}`],
    [`http://${after}/`, "ok", `just above ${last}`],
  ];
}

const SCHEMES: Row[] = [
  ["https://example.com/hook", "ok", "https"],
  ["http://example.com/hook", "ok", "http"],
  ["HTTP://example.com/", "ok", "mixed case scheme is normalised"],
  ["HtTpS://Example.COM/", "ok", "mixed case scheme and host"],
  ["  https://example.com/  ", "ok", "surrounding spaces trimmed"],
  ["\thttps://example.com/\n", "ok", "tab/newline trimmed"],
  ["\u0000https://example.com/", "ok", "leading C0 control stripped by parser"],
  ["https://exa\tmple.com/", "ok", "inner tab removed by parser"],
  ["ftp://example.com/file", "scheme", "ftp"],
  ["file:///etc/passwd", "scheme", "file"],
  ["javascript:alert(1)", "scheme", "javascript"],
  ["data:text/plain,hello", "scheme", "data"],
  ["ws://example.com/", "scheme", "ws"],
  ["wss://example.com/", "scheme", "wss"],
  ["blob:https://example.com/uuid", "scheme", "blob"],
  ["gopher://example.com/", "scheme", "gopher"],
  ["\u0001ftp://example.com/", "scheme", "control chars do not hide scheme"],
  ["", "invalid", "empty"],
  ["   ", "invalid", "whitespace only"],
  ["garbage", "invalid", "no scheme"],
  ["example.com/hook", "invalid", "no scheme with host"],
  ["//example.com/", "invalid", "protocol-relative"],
  ["http://", "invalid", "no host"],
  ["http:///", "invalid", "empty host"],
  ["https://exa mple.com/", "invalid", "space in host"],
  ["https://exa<mple.com/", "invalid", "forbidden host code point"],
  ["http://example.com:99999/", "invalid", "port out of range"],
  ["http://[::1/", "invalid", "unterminated bracket"],
];

const CREDENTIALS: Row[] = [
  ["http://user@example.com/", "credentials", "user only"],
  ["http://user:pass@example.com/", "credentials", "user and password"],
  ["http://:pass@example.com/", "credentials", "password only"],
  ["http://@example.com/", "ok", "empty userinfo is not credentials"],
  [
    "http://example.com@127.0.0.1/",
    "credentials",
    "userinfo is example.com, host is 127.0.0.1: rejected either way",
  ],
  ["http://user@127.0.0.1/", "credentials", "credentials checked before host"],
  ["http://127.0.0.1#@example.com/", "ipv4", "fragment hides @; host is 127.0.0.1"],
  ["http://127.0.0.1?@example.com/", "ipv4", "query hides @; host is 127.0.0.1"],
  ["http://127.0.0.1/@example.com/", "ipv4", "path hides @; host is 127.0.0.1"],
  ["http://example.com\\@127.0.0.1/", "ok", "backslash ends authority; host is example.com"],
  ["http://127.0.0.1\\@example.com/", "ipv4", "backslash ends authority; host is 127.0.0.1"],
  ["http://example.com:80@127.0.0.1/", "credentials", "port-looking userinfo"],
  ["http://a@b@127.0.0.1/", "credentials", "multiple @, last wins as host"],
  ["http://user%40x@example.com/", "credentials", "percent-encoded @ in userinfo"],
  ["https://example.com/path@evil.test", "ok", "@ in path is harmless"],
];

const HOSTNAMES: Row[] = [
  ["http://localhost/", "hostname", "localhost"],
  ["http://LOCALHOST/", "hostname", "uppercase"],
  ["http://LocalHost:8080/x", "hostname", "mixed case with port"],
  ["http://localhost./", "hostname", "trailing dot"],
  ["http://localhost.../", "hostname", "multiple trailing dots"],
  ["http://foo.localhost/", "hostname", "subdomain of localhost"],
  ["http://a.b.localhost./", "hostname", "nested with trailing dot"],
  ["http://foo.local/", "hostname", ".local mDNS"],
  ["http://foo.local./", "hostname", ".local trailing dot"],
  ["http://FOO.LOCAL/", "hostname", ".local uppercase"],
  ["http://nas.internal/", "hostname", ".internal"],
  ["http://db.corp.internal./", "hostname", ".internal nested trailing dot"],
  ["http://host.localdomain/", "hostname", ".localdomain"],
  ["http://router.home.arpa/", "hostname", ".home.arpa (RFC 8375)"],
  ["http://printer.lan/", "hostname", ".lan"],
  ["http://wiki.intranet/", "hostname", ".intranet"],
  ["http://git.corp/", "hostname", ".corp"],
  ["http://nas.home/", "hostname", ".home"],
  ["http://intranet/", "hostname", "single label"],
  ["http://redis/", "hostname", "single label container name"],
  ["http://metadata/", "hostname", "single label"],
  ["http://redis:6379/", "hostname", "single label with port"],
  ["http://redis./", "hostname", "single label trailing dot"],
  ["http://ex%61mple/", "hostname", "percent-encoded host resolves to single label"],
  ["http://loc%61lhost/", "hostname", "percent-encoded localhost"],
  ["http://%6c%6f%63%61%6c%68%6f%73%74/", "hostname", "fully percent-encoded localhost"],
  ["http://localhost%2e/", "hostname", "encoded trailing dot"],
  ["http://foo.local%2e/", "hostname", "encoded trailing dot on .local"],
  ["http://ｌｏｃａｌｈｏｓｔ/", "hostname", "fullwidth localhost"],
  ["http://localhost。/", "hostname", "ideographic full stop trailing dot"],
  // Node 22 throws on this host (category "invalid"); newer Node parses it (category "hostname").
  ["http://xn--localhost/", "rejected", "punycode-looking single label"],
  ["http://xn--lcalhost-.example/", "ok", "punycode-looking label under a public name"],
  ["http://%00localhost/", "invalid", "encoded NUL in host"],
  ["http://exa%mple.com/", "invalid", "bad percent escape in host"],
  ["http://notlocalhost.com/", "ok", "suffix match requires a dot boundary"],
  ["http://localhost.example.com/", "ok", "localhost as a non-final label"],
  ["http://mylocal.com/", "ok", "contains local but is public"],
  ["http://internal.example.com/", "ok", "internal as a non-final label"],
  ["http://xn--bcher-kva.example/", "ok", "punycode IDN"],
  ["http://bücher.example/", "ok", "unicode IDN"],
  ["http://example.com./", "ok", "public name with trailing dot"],
  ["https://hooks.slack.com/services/T00/B00/XX", "ok", "typical webhook"],
  ["http://api.acme.org:8080/webhook?v=1", "ok", "port and query"],
  ["https://example.com:8443/path/to?x=1&y=2#frag", "ok", "explicit port, query, fragment"],
  ["https://sub.domain.example.co.uk/a/b/c", "ok", "deep public name"],
  ["http://a-b.example.com/", "ok", "hyphenated label"],
];

const OWN_HOST: Row[] = [
  [`https://${SELF}/i/abc`, "own-host", "exact"],
  [`https://${SELF.toUpperCase()}/i/abc`, "own-host", "uppercase"],
  [`https://${SELF}./i/abc`, "own-host", "trailing dot"],
  [`https://${SELF}:8443/i/abc`, "own-host", "explicit port"],
  [`http://${SELF}:80/`, "own-host", "http with port"],
  [`https://${SELF}.:8443/`, "own-host", "trailing dot and port"],
  [`https://${SELF.replace("weir", "w%65ir")}/`, "own-host", "percent-encoded char"],
  ["https://other.example.dev/i/abc", "ok", "different host"],
  [`https://sub.${SELF}/`, "ok", "subdomain is a different host"],
  [`https://x${SELF}/`, "ok", "suffix without boundary"],
];

const IPV4_NUMERIC_FORMS: Row[] = [
  ["http://2130706433/", "ipv4", "decimal 127.0.0.1"],
  ["http://0x7f000001/", "ipv4", "hex 127.0.0.1"],
  ["http://0X7F000001/", "ipv4", "uppercase hex"],
  ["http://0x7f.1/", "ipv4", "hex+decimal short form"],
  ["http://0x7f.0x0.0x0.0x1/", "ipv4", "hex per octet"],
  ["http://0177.0.0.1/", "ipv4", "octal first octet"],
  ["http://017700000001/", "ipv4", "octal 32-bit"],
  ["http://0177.0.0.01/", "ipv4", "octal leading zeros"],
  ["http://127.1/", "ipv4", "short a.b"],
  ["http://127.0.1/", "ipv4", "short a.b.c (127.0.0.1)"],
  ["http://127.0.0.1./", "ipv4", "trailing dot"],
  ["http://127.0.0.1../", "ipv4", "parser keeps double dot as a name; validator strips dots"],
  ["http://0x7f.0.0.1/", "ipv4", "mixed hex and decimal"],
  ["http://0177.0x0.0.1/", "ipv4", "mixed octal, hex, decimal"],
  ["http://000127.0.0.1/", "ok", "000127 is octal 87, public"],
  ["http://000177.0.0.1/", "ipv4", "leading zeros octal 127"],
  ["http://127.000.000.001/", "ipv4", "padded zeros"],
  ["http://0/", "ipv4", "0 is 0.0.0.0"],
  ["http://0.0.0.0/", "ipv4", "unspecified"],
  ["http://00/", "ipv4", "octal zero"],
  ["http://0x0/", "ipv4", "hex zero"],
  ["http://127。0。0。1/", "ipv4", "ideographic dots"],
  ["http://１２７.0.0.1/", "ipv4", "fullwidth digits"],
  ["http://4294967295/", "ipv4", "max 32-bit is broadcast"],
  ["http://0xffffffff/", "ipv4", "hex broadcast"],
  ["http://4294967296/", "invalid", "overflow 2^32"],
  ["http://0x100000000/", "invalid", "hex overflow"],
  ["http://256.1.1.1/", "invalid", "octet overflow"],
  ["http://1.1.1.256/", "invalid", "last octet overflow"],
  ["http://1.2.3.4.5/", "invalid", "five numeric labels rejected by parser"],
  ["http://1.2.3.4.5.com/", "ok", "numeric labels under a public name"],
  ["http://999999999999999999999/", "invalid", "huge decimal"],
  ["http://0x/", "ipv4", "bare 0x parses as 0"],
  ["http://0xg/", "hostname", "not hex: single-label name"],
  ["http://134744072/", "ok", "decimal 8.8.8.8"],
  ["http://0x08080808/", "ok", "hex 8.8.8.8"],
  ["http://8.8.8/", "ok", "short form of public 8.8.0.8"],
  ["http://01.01.01.01/", "ok", "octal 1.1.1.1 stays public"],
  ["http://0300.0250.0.1/", "ipv4", "octal 192.168.0.1"],
  ["http://3232235521/", "ipv4", "decimal 192.168.0.1"],
  ["http://0xa9fea9fe/", "ipv4", "hex 169.254.169.254 (metadata)"],
  ["http://2852039166/", "ipv4", "decimal 169.254.169.254 (metadata)"],
  ["http://169.254.169.254/latest/meta-data/", "ipv4", "cloud metadata"],
];

const IPV4_RANGES: Row[] = [
  ...ipv4Range("0.0.0.0", "0.255.255.255", "255.255.255.254", "1.0.0.0").slice(0, 2),
  ["http://1.0.0.0/", "ok", "just above 0/8"],
  ...ipv4Range("10.0.0.0", "10.255.255.255", "9.255.255.255", "11.0.0.0"),
  ...ipv4Range("100.64.0.0", "100.127.255.255", "100.63.255.255", "100.128.0.0"),
  ...ipv4Range("127.0.0.0", "127.255.255.255", "126.255.255.255", "128.0.0.0"),
  ...ipv4Range("169.254.0.0", "169.254.255.255", "169.253.255.255", "169.255.0.0"),
  ...ipv4Range("172.16.0.0", "172.31.255.255", "172.15.255.255", "172.32.0.0"),
  ...ipv4Range("192.0.0.0", "192.0.0.255", "191.255.255.255", "192.0.1.0"),
  ...ipv4Range("192.0.2.0", "192.0.2.255", "192.0.1.255", "192.0.3.0"),
  ...ipv4Range("192.88.99.0", "192.88.99.255", "192.88.98.255", "192.88.100.0"),
  ...ipv4Range("192.168.0.0", "192.168.255.255", "192.167.255.255", "192.169.0.0"),
  ...ipv4Range("198.18.0.0", "198.19.255.255", "198.17.255.255", "198.20.0.0"),
  ...ipv4Range("198.51.100.0", "198.51.100.255", "198.51.99.255", "198.51.101.0"),
  ...ipv4Range("203.0.113.0", "203.0.113.255", "203.0.112.255", "203.0.114.0"),
  ["http://224.0.0.0/", "ipv4", "multicast start"],
  ["http://239.255.255.255/", "ipv4", "multicast end"],
  ["http://223.255.255.255/", "ok", "just below multicast"],
  ["http://240.0.0.0/", "ipv4", "reserved start"],
  ["http://255.255.255.254/", "ipv4", "reserved end"],
  ["http://255.255.255.255/", "ipv4", "limited broadcast"],
  ["http://8.8.8.8/", "ok", "public"],
  ["http://1.1.1.1:8443/x", "ok", "public with port"],
  ["http://192.0.1.1/", "ok", "public next to 192.0.0/24"],
  ["http://100.100.100.200/", "ipv4", "alibaba metadata in CGNAT"],
];

const IPV6_BLOCKED: Row[] = [
  ["http://[::]/", "ipv6", "unspecified"],
  ["http://[::1]/", "ipv6", "loopback"],
  ["http://[0:0:0:0:0:0:0:1]/", "ipv6", "loopback expanded"],
  ["http://[0000:0000:0000:0000:0000:0000:0000:0001]/", "ipv6", "loopback padded"],
  ["http://[::0001]/", "ipv6", "loopback leading zeros"],
  ["http://[::1]:8080/", "ipv6", "loopback with port"],
  ["http://[::ffff:127.0.0.1]/", "ipv6", "mapped dotted"],
  ["http://[::FFFF:127.0.0.1]/", "ipv6", "mapped uppercase"],
  ["http://[::ffff:7f00:1]/", "ipv6", "mapped hex"],
  ["http://[0:0:0:0:0:ffff:7f00:1]/", "ipv6", "mapped expanded"],
  ["http://[::ffff:10.0.0.1]/", "ipv6", "mapped 10/8"],
  ["http://[::ffff:192.168.1.1]/", "ipv6", "mapped 192.168/16"],
  ["http://[::ffff:169.254.169.254]/", "ipv6", "mapped metadata"],
  ["http://[::ffff:0.0.0.0]/", "ipv6", "mapped 0.0.0.0"],
  ["http://[::ffff:0:127.0.0.1]/", "ipv6", "SIIT translated"],
  ["http://[::ffff:0:7f00:1]/", "ipv6", "SIIT translated hex"],
  ["http://[::127.0.0.1]/", "ipv6", "IPv4-compatible"],
  ["http://[::7f00:1]/", "ipv6", "IPv4-compatible hex"],
  ["http://[::8.8.8.8]/", "ipv6", "IPv4-compatible with public v4 (deprecated, blocked)"],
  ["http://[::1:2]/", "ipv6", "zero-compressed ::1:2 in 0::/8"],
  ["http://[::5efe:127.0.0.1]/", "ipv6", "ISATAP-style in 0::/8"],
  ["http://[0:0:0:ffff::1]/", "ipv6", "odd 0::/8 form"],
  ["http://[64:ff9b::127.0.0.1]/", "ipv6", "NAT64 loopback"],
  ["http://[64:ff9b::7f00:1]/", "ipv6", "NAT64 loopback hex"],
  ["http://[64:ff9b::a00:1]/", "ipv6", "NAT64 10.0.0.1"],
  ["http://[64:ff9b::169.254.169.254]/", "ipv6", "NAT64 metadata"],
  ["http://[64:ff9b:1::1]/", "ipv6", "NAT64 local-use /48"],
  ["http://[64:ff9b:1:ffff::]/", "ipv6", "NAT64 local-use inside /48"],
  ["http://[64:ff9b:2::1]/", "ipv6", "unassigned within 64:ff9b::/32"],
  ["http://[2002:7f00:1::]/", "ipv6", "6to4 embedding 127.0.0.1 (known bypass)"],
  ["http://[2002:7f00:0001::1]/", "ipv6", "6to4 127.0.0.1 with iid"],
  ["http://[2002:a00:1::]/", "ipv6", "6to4 10.0.0.1"],
  ["http://[2002:c0a8:101::]/", "ipv6", "6to4 192.168.1.1"],
  ["http://[2002:a9fe:a9fe::]/", "ipv6", "6to4 metadata"],
  ["http://[2002:ac10:1::]/", "ipv6", "6to4 172.16.0.1"],
  ["http://[2002:0:0::]/", "ipv6", "6to4 0.0.0.0"],
  ["http://[2002:ffff:ffff::]/", "ipv6", "6to4 broadcast"],
  ["http://[2001::]/", "ipv6", "Teredo"],
  ["http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/", "ipv6", "Teredo with public server"],
  ["http://[2001:0:0:0:0:0:0:1]/", "ipv6", "Teredo expanded"],
  ["http://[2001:1::1]/", "ipv6", "2001::/23 IETF protocol assignments"],
  ["http://[2001:1ff:ffff::]/", "ipv6", "end of 2001::/23"],
  ["http://[2001:db8::1]/", "ipv6", "documentation"],
  ["http://[2001:DB8:abcd::1]/", "ipv6", "documentation uppercase"],
  ["http://[2001:db8:ffff:ffff:ffff:ffff:ffff:ffff]/", "ipv6", "end of documentation"],
  ["http://[3fff::1]/", "ipv6", "RFC 9637 documentation"],
  ["http://[3fff:fff:ffff::]/", "ipv6", "end of 3fff::/20"],
  ["http://[5f00::1]/", "ipv6", "SRv6 SIDs"],
  ["http://[ff::1]/", "ipv6", "0::/8 reserved (not multicast)"],
  ["http://[1::]/", "ipv6", "1:: is under 0::/8"],
  ["http://[100::]/", "ipv6", "discard"],
  ["http://[100::1:2:3]/", "ipv6", "inside discard /64"],
  ["http://[100:0:0:0:ffff:ffff:ffff:ffff]/", "ipv6", "end of discard"],
  ["http://[100:0:0:1::1]/", "ipv6", "dummy prefix 100:0:0:1::/64"],
  ["http://[100:1::1]/", "ipv6", "elsewhere in reserved 100::/8"],
  ["http://[1ff:ffff::1]/", "ipv6", "last address range of 100::/8"],
  ["http://[fc00::]/", "ipv6", "ULA start"],
  ["http://[fd12:3456:789a::1]/", "ipv6", "ULA"],
  ["http://[fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff]/", "ipv6", "ULA end"],
  ["http://[FD00::1]/", "ipv6", "ULA uppercase"],
  ["http://[fe80::1]/", "ipv6", "link-local"],
  ["http://[fe80::1%25eth0]/", "invalid", "zone id rejected by parser"],
  ["http://[fe80::1%eth0]/", "invalid", "raw zone id rejected by parser"],
  ["http://[febf:ffff::]/", "ipv6", "end of link-local"],
  ["http://[fec0::1]/", "ipv6", "site-local"],
  ["http://[feff:ffff::]/", "ipv6", "end of site-local"],
  ["http://[ff00::]/", "ipv6", "multicast start"],
  ["http://[ff02::1]/", "ipv6", "all nodes"],
  ["http://[ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff]/", "ipv6", "multicast end"],
];

const IPV6_MALFORMED: Row[] = [
  ["http://[1:2:3:4:5:6:7:8:9]/", "invalid", "too many groups"],
  ["http://[1:2:3:4:5:6:7]/", "invalid", "too few groups"],
  ["http://[1::2::3]/", "invalid", "double compression"],
  ["http://[:::1]/", "invalid", "triple colon"],
  ["http://[::g]/", "invalid", "non-hex digit"],
  ["http://[12345::]/", "invalid", "group too long"],
  ["http://[1:2:3:4:5:6:7::8]/", "invalid", "compression with full groups"],
  ["http://[::1.2.3]/", "invalid", "short embedded v4"],
  ["http://[::256.1.1.1]/", "invalid", "embedded v4 octet overflow"],
  ["http://[]/", "invalid", "empty brackets"],
  ["http://[1:2:3:4:5:6:1.2.3.4:7]/", "invalid", "v4 not last"],
  ["http://::1/", "invalid", "unbracketed v6"],
  ["http://[::1]x/", "invalid", "junk after bracket"],
  ["http://[example.com]/", "invalid", "name in brackets"],
  ["http://[127.0.0.1]/", "invalid", "v4 in brackets"],
];

const IPV6_ALLOWED: Row[] = [
  ["http://[2606:4700:4700::1111]/", "ok", "cloudflare dns"],
  ["https://[2606:4700:4700::1111]:8443/hook?x=1#f", "ok", "public v6 with port, query, fragment"],
  ["http://[2001:4860:4860::8888]/", "ok", "google dns (2001:4860 outside 2001::/23)"],
  ["http://[2001:200::1]/", "ok", "just above 2001::/23"],
  ["http://[2001:db9::1]/", "ok", "just above documentation"],
  ["http://[2001:db7::1]/", "ok", "just below documentation"],
  ["http://[2002:808:808::]/", "ok", "6to4 embedding public 8.8.8.8"],
  ["http://[2002:ac0f:ffff::]/", "ok", "6to4 172.15.255.255 (just outside 172.16/12)"],
  ["http://[2002:ac20:0::]/", "ok", "6to4 172.32.0.0"],
  ["http://[::ffff:8.8.8.8]/", "ok", "mapped public v4"],
  ["http://[::ffff:808:808]/", "ok", "mapped public v4 hex"],
  ["http://[::ffff:0:8.8.8.8]/", "ok", "SIIT public v4"],
  ["http://[64:ff9b::8.8.8.8]/", "ok", "NAT64 public v4"],
  ["http://[64:ff9b::808:808]/", "ok", "NAT64 public v4 hex"],
  ["http://[3ffe::1]/", "ok", "outside 3fff::/20"],
  ["http://[4000::1]/", "ok", "global unicast"],
];

describe("validateReplayUrl table", () => {
  const groups: [string, Row[]][] = [
    ["schemes and syntax", SCHEMES],
    ["credentials", CREDENTIALS],
    ["hostnames", HOSTNAMES],
    ["own host", OWN_HOST],
    ["ipv4 numeric forms", IPV4_NUMERIC_FORMS],
    ["ipv4 ranges", IPV4_RANGES],
    ["ipv6 blocked", IPV6_BLOCKED],
    ["ipv6 malformed", IPV6_MALFORMED],
    ["ipv6 allowed", IPV6_ALLOWED],
  ];

  for (const [name, rows] of groups) {
    describe(name, () => {
      it.each(rows)("%s -> %s (%s)", (input, expected) => {
        const result = validateReplayUrl(input, SELF);
        if (expected === "ok") {
          expect(result.ok).toBe(true);
        } else {
          expect(result.ok).toBe(false);
          if (!result.ok && expected !== "rejected") expect(result.category).toBe(expected);
        }
      });
    });
  }
});

describe("validateReplayUrl result shape", () => {
  it("returns the parsed URL on success", () => {
    const result = validateReplayUrl("https://example.com:8443/a?b=1#c", SELF);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url.href).toBe("https://example.com:8443/a?b=1#c");
    }
  });

  it("gives human-readable reasons that do not echo the input", () => {
    const secret = "s3cr3t-token";
    const result = validateReplayUrl(`https://user:${secret}@example.com/`, SELF);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/credentials/i);
      expect(result.reason).not.toContain(secret);
    }
  });

  it("works without an instance hostname", () => {
    expect(validateReplayUrl(`https://${SELF}/`).ok).toBe(true);
  });

  it("normalises the instance hostname (case, dot, port)", () => {
    for (const self of [SELF.toUpperCase(), `${SELF}.`, `${SELF}:8787`]) {
      const result = validateReplayUrl(`https://${SELF}/`, self);
      expect(result.ok, self).toBe(false);
    }
  });

  it("blocks a hostile instance hostname that equals localhost-like names consistently", () => {
    const result = validateReplayUrl("http://localhost/", "localhost");
    expect(result.ok).toBe(false);
  });

  it("does not hang on pathological input", () => {
    const start = Date.now();
    validateReplayUrl(`http://${"1:".repeat(50_000)}/`, SELF);
    validateReplayUrl(`http://[${":".repeat(50_000)}]/`, SELF);
    validateReplayUrl(`http://${"a.".repeat(50_000)}com/`, SELF);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
