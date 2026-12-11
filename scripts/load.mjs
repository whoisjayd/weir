#!/usr/bin/env node
// Load check for a running Weir instance. Node 22+, no dependencies.
//   WEIR_TOKEN=... node scripts/load.mjs --url http://127.0.0.1:8794 --count 200 --rate 20 --inboxes 2
// The token is read from the WEIR_TOKEN environment variable only, never from a flag.

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .flatMap((arg, i, all) => (arg.startsWith("--") ? [[arg.slice(2), all[i + 1]]] : [])),
);
const url = (args.url ?? "").replace(/\/+$/, "");
const count = Number(args.count ?? 200);
const rate = Number(args.rate ?? 20);
const inboxCount = Number(args.inboxes ?? 2);
const token = process.env.WEIR_TOKEN;
const INGEST_PER_MINUTE = 120;

if (!url || !token || ![count, rate, inboxCount].every((n) => Number.isInteger(n) && n > 0)) {
  console.error(
    "Usage: WEIR_TOKEN=... node scripts/load.mjs --url <base> [--count 200] [--rate 20] [--inboxes 2]",
  );
  process.exit(2);
}
if (count / inboxCount > INGEST_PER_MINUTE) {
  console.warn(
    `warning: ${Math.ceil(count / inboxCount)} events per inbox exceeds the ${INGEST_PER_MINUTE}/min ingest limit; use --inboxes ${Math.ceil(count / INGEST_PER_MINUTE)} or more`,
  );
}

const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

async function api(path, init = {}) {
  const res = await fetch(`${url}${path}`, { ...init, headers: { ...auth, ...init.headers } });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} -> ${res.status}`);
  return res.json();
}

function percentile(sorted, p) {
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function openLive(inbox) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${url.replace(/^http/, "ws")}/ws/${inbox.id}`);
    inbox.ws = ws;
    ws.addEventListener("error", () => reject(new Error("websocket error")));
    ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "auth", token })));
    ws.addEventListener("message", (message) => {
      const received = performance.now();
      const data = JSON.parse(message.data);
      if (data.type === "ready") return resolve();
      if (data.type !== "event") return;
      const seq = Number(new URLSearchParams(data.event.query).get("seq"));
      inbox.received.push({ id: data.event.id, seq, latency: received - inbox.sentAt.get(seq) });
    });
  });
}

const inboxes = [];
for (let i = 0; i < inboxCount; i++) {
  const { inbox } = await api("/api/inboxes", {
    method: "POST",
    body: JSON.stringify({ name: `load-${i}` }),
  });
  inboxes.push({ id: inbox.id, received: [], sentAt: new Map(), failed: 0, sent: 0 });
}

try {
  await Promise.all(inboxes.map(openLive));

  const started = performance.now();
  const pending = [];
  for (let seq = 0; seq < count; seq++) {
    const wait = started + (seq * 1000) / rate - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const inbox = inboxes[seq % inboxCount];
    inbox.sentAt.set(seq, performance.now());
    inbox.sent++;
    pending.push(
      fetch(`${url}/i/${inbox.id}/load?seq=${seq}`, { method: "POST", body: `event ${seq}` })
        .then((res) => {
          if (res.status !== 200) inbox.failed++;
        })
        .catch(() => {
          inbox.failed++;
        }),
    );
  }
  await Promise.all(pending);

  const expected = inboxes.reduce((n, i) => n + i.sent - i.failed, 0);
  const deadline = Date.now() + 5000;
  while (inboxes.reduce((n, i) => n + i.received.length, 0) < expected && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }

  let idInversions = 0;
  let sendInversions = 0;
  const latencies = [];
  for (const inbox of inboxes) {
    for (let i = 1; i < inbox.received.length; i++) {
      if (inbox.received[i].id <= inbox.received[i - 1].id) idInversions++;
      if (inbox.received[i].seq < inbox.received[i - 1].seq) sendInversions++;
    }
    latencies.push(...inbox.received.map((r) => r.latency));
  }
  latencies.sort((a, b) => a - b);
  const received = inboxes.reduce((n, i) => n + i.received.length, 0);
  const failed = inboxes.reduce((n, i) => n + i.failed, 0);

  console.log(`sent ${count} over ${inboxCount} inbox(es) at ${rate}/s`);
  console.log(`accepted ${count - failed}, rejected or failed ${failed}`);
  console.log(`received live ${received} of ${expected} expected`);
  console.log(`live order inversions (event id order): ${idInversions}`);
  console.log(`send order inversions (informational, requests overlap): ${sendInversions}`);
  console.log(
    `live latency ms: p50 ${percentile(latencies, 50).toFixed(1)}  p95 ${percentile(latencies, 95).toFixed(1)}`,
  );
  process.exitCode = received === expected && idInversions === 0 && failed === 0 ? 0 : 1;
} finally {
  for (const inbox of inboxes) {
    inbox.ws?.close();
    await api(`/api/inboxes/${inbox.id}`, { method: "DELETE" }).catch(() => {});
  }
}
