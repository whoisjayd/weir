import { listDurableObjectIds, reset, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { INBOX_ID } from "../../src/shared/constants";
import { createSignedInboxId, verifySignedInboxId } from "../../src/worker/auth/inbox-id";
import { toBase64Url } from "../../src/worker/ingest/ingest";
import { api, createInbox, ORIGIN, TOKEN, testEnv } from "./helpers";

afterEach(() => reset());

const FORMAT = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/;
const encoder = new TextEncoder();

/** Independent derivation: HKDF-SHA256(token, info = purpose) as the HMAC key. */
async function expectedSignature(token: string, rawId: string): Promise<string> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(token), "HKDF", false, [
    "deriveKey",
  ]);
  const key = await crypto.subtle.deriveKey(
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
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(rawId));
  return toBase64Url(new Uint8Array(mac)).slice(0, INBOX_ID.signatureChars);
}

describe("signed inbox ids", () => {
  it("are 22 random chars, a dot and a 22 char HKDF-HMAC signature", async () => {
    const id = await createInbox();
    expect(id).toMatch(FORMAT);
    const [raw, signature] = id.split(".") as [string, string];
    expect(signature).toBe(await expectedSignature(TOKEN, raw));
    const other = await createSignedInboxId(TOKEN);
    expect(other.split(".")[0]).not.toBe(raw);
  });

  it("verify only for the token that signed them", async () => {
    const id = await createSignedInboxId(TOKEN);
    expect(await verifySignedInboxId(id, TOKEN)).toBe(true);
    expect(await verifySignedInboxId(id, `${TOKEN}-rotated`)).toBe(false);
  });

  it("reject any tampering, wrong lengths and legacy shapes", async () => {
    const id = await createSignedInboxId(TOKEN);
    const [raw, sig] = id.split(".") as [string, string];
    const flip = (value: string, at: number) =>
      value.slice(0, at) + (value[at] === "A" ? "B" : "A") + value.slice(at + 1);
    const bad = [
      `${flip(raw, 0)}.${sig}`,
      `${raw}.${flip(sig, 21)}`,
      `${raw}.${sig.slice(1)}`,
      `${raw.slice(1)}.${sig}`,
      `${raw}${sig}`,
      `${raw}.${sig}.`,
      `${raw}.${sig}x`,
      "aaaaaaaaaaaa.bbbbbbbbbbbbbbbb",
      "",
      ".",
    ];
    for (const candidate of bad)
      expect(await verifySignedInboxId(candidate, TOKEN), candidate).toBe(false);
  });

  it("never instantiate a Durable Object for forged ids on any route", async () => {
    const forged = `${"a".repeat(22)}.${"b".repeat(22)}`;
    const before = (await listDurableObjectIds(testEnv.INBOX_DO)).length;
    const attempts = [
      SELF.fetch(`${ORIGIN}/i/${forged}`, { method: "POST", body: "x" }),
      SELF.fetch(`${ORIGIN}/i/${forged}`, { method: "OPTIONS" }),
      SELF.fetch(`${ORIGIN}/ws/${forged}`, { headers: { upgrade: "websocket" } }),
      api(`/api/inboxes/${forged}`),
      api(`/api/inboxes/${forged}`, { method: "DELETE" }),
      api(`/api/inboxes/${forged}/events`),
      api(`/api/inboxes/${forged}/response`, { method: "PATCH", json: { status: 201 } }),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404);
    expect((await listDurableObjectIds(testEnv.INBOX_DO)).length).toBe(before);
  });
});
