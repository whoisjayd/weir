import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { api, createInbox, testEnv } from "./helpers";

afterEach(() => reset());

describe("inbox API", () => {
  it("requires the admin token", async () => {
    for (const headers of [
      { authorization: "" },
      { authorization: "Bearer nope" },
      { authorization: "Basic abc" },
    ]) {
      const res = await api("/api/inboxes", { headers });
      expect(res.status).toBe(401);
    }
    expect((await api("/api/auth/verify")).status).toBe(200);
  });

  it("verifies the token and returns limits", async () => {
    const body = (await (await api("/api/auth/verify")).json()) as { ok: boolean; limits: unknown };
    expect(body.ok).toBe(true);
    expect(body.limits).toMatchObject({ maxBodyBytes: 262144 });
  });

  it("creates, renames and reads an inbox, mirroring the name in the listing", async () => {
    const id = await createInbox("  Original   name ");
    const detail = (await (await api(`/api/inboxes/${id}`)).json()) as {
      inbox: { name: string; id: string };
    };
    expect(detail.inbox).toMatchObject({ id, name: "Original name" });

    const renamed = await api(`/api/inboxes/${id}`, { method: "PATCH", json: { name: "Renamed" } });
    expect(renamed.status).toBe(200);
    const list = (await (await api("/api/inboxes")).json()) as { inboxes: Array<{ name: string }> };
    expect(list.inboxes[0]?.name).toBe("Renamed");
    expect(
      (await api(`/api/inboxes/${id}`, { method: "PATCH", json: { name: "  " } })).status,
    ).toBe(400);
  });

  it("uses no secondary indexes", async () => {
    const id = await createInbox();
    const indexes = await runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) =>
      state.storage.sql
        .exec("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'")
        .toArray(),
    );
    expect(indexes).toHaveLength(0);
  });
});
