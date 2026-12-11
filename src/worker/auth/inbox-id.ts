import { INBOX_ID } from "../../shared/constants";
import { toBase64Url } from "../ingest/ingest";
import { timingSafeEqualStr } from "./token";

const INBOX_ID_REGEX = new RegExp(
  `^[A-Za-z0-9_-]{${Math.ceil((INBOX_ID.randomBytes * 4) / 3)}}\\.[A-Za-z0-9_-]{${INBOX_ID.signatureChars}}$`,
);
const encoder = new TextEncoder();

let cachedToken: string | null = null;
let cachedKey: Promise<CryptoKey> | null = null;

/**
 * The signing key is derived from the admin token with HKDF and a fixed purpose label, so the
 * token itself is never used directly as an HMAC key.
 */
function signingKey(adminToken: string): Promise<CryptoKey> {
  if (cachedKey && cachedToken === adminToken) return cachedKey;
  cachedToken = adminToken;
  cachedKey = crypto.subtle
    .importKey("raw", encoder.encode(adminToken), "HKDF", false, ["deriveKey"])
    .then((base) =>
      crypto.subtle.deriveKey(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: new Uint8Array(),
          info: encoder.encode(INBOX_ID.signingPurpose),
        },
        base,
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign"],
      ),
    );
  return cachedKey;
}

async function sign(rawId: string, adminToken: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await signingKey(adminToken), encoder.encode(rawId));
  return toBase64Url(new Uint8Array(mac)).slice(0, INBOX_ID.signatureChars);
}

export async function createSignedInboxId(adminToken: string): Promise<string> {
  const random = new Uint8Array(INBOX_ID.randomBytes);
  crypto.getRandomValues(random);
  const rawId = toBase64Url(random);
  return `${rawId}.${await sign(rawId, adminToken)}`;
}

/** Checks shape and signature without touching any Durable Object. */
export async function verifySignedInboxId(inboxId: string, adminToken: string): Promise<boolean> {
  if (!INBOX_ID_REGEX.test(inboxId)) return false;
  const [rawId = "", signature = ""] = inboxId.split(".");
  return timingSafeEqualStr(await sign(rawId, adminToken), signature);
}
