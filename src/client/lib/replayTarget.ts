export type TargetCheck =
  | { ok: true; url: string }
  | { ok: false; error: string; unreachable?: boolean };

const PRIVATE_V4 = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\./,
];

function isPrivateHost(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (name === "localhost" || name.endsWith(".localhost")) return true;
  if (name.endsWith(".local") || name.endsWith(".internal")) return true;
  if (
    name === "::1" ||
    name === "::" ||
    /^f[cd][0-9a-f]{2}:/.test(name) ||
    name.startsWith("fe80:")
  ) {
    return true;
  }
  return PRIVATE_V4.some((pattern) => pattern.test(name));
}

/** Client-side pre-check of a replay target. The server remains the authority (invalid_target). */
export function checkReplayTarget(input: string): TargetCheck {
  const value = input.trim();
  if (value === "") return { ok: false, error: "Enter the URL that should receive the request." };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "Enter a full URL such as https://example.com/webhooks." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "Use an http:// or https:// URL." };
  }
  if (isPrivateHost(url.hostname)) {
    return {
      ok: false,
      unreachable: true,
      error: "Weir runs on Cloudflare and cannot reach localhost or private network addresses.",
    };
  }
  return { ok: true, url: url.toString() };
}
