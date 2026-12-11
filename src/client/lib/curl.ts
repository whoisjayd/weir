import { ROUTES } from "../../shared/constants";
import type { WebhookEvent } from "../../shared/contract";
import { decodeBody } from "./body";
import { normalizeQuery } from "./query";

/** Headers curl computes itself or that only make sense for the original connection. */
const SKIPPED = new Set(["host", "content-length", "connection", "transfer-encoding", "expect"]);

export function ingestUrl(origin: string, inboxId: string): string {
  return `${origin}${ROUTES.ingestPrefix}/${inboxId}`;
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export interface CurlResult {
  command: string;
  /** True when a binary body had to be left out of the command. */
  bodyOmitted: boolean;
}

/** Rebuilds the request as a curl command aimed at the ingest URL. Binary bodies are omitted. */
export function buildCurl(event: WebhookEvent, origin: string, inboxId: string): CurlResult {
  const path = event.path.startsWith("/") ? event.path : `/${event.path}`;
  const url = `${ingestUrl(origin, inboxId)}${path === "/" ? "" : path}${normalizeQuery(event.query)}`;
  const verb =
    event.method === "HEAD"
      ? "curl --head"
      : `curl -X ${/^[A-Za-z]+$/.test(event.method) ? event.method : shellQuote(event.method)}`;
  const parts = [`${verb} ${shellQuote(url)}`];
  for (const [name, value] of Object.entries(event.headers)) {
    if (!SKIPPED.has(name.toLowerCase())) parts.push(`-H ${shellQuote(`${name}: ${value}`)}`);
  }
  const decoded = decodeBody(event);
  if (decoded.kind === "json" || decoded.kind === "text") {
    parts.push(`--data-raw ${shellQuote(decoded.text)}`);
  }
  return { command: parts.join(" \\\n  "), bodyOmitted: decoded.kind === "binary" };
}

export function sampleCurl(url: string): string {
  const body = '{"type":"invoice.paid","amount":4200,"currency":"usd"}';
  return `curl -X POST ${shellQuote(`${url}/stripe`)} \\\n  -H 'Content-Type: application/json' \\\n  -d ${shellQuote(body)}`;
}
