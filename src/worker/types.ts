import type { InboxDurableObject } from "./inbox/inbox-do";
import type { RegistryDurableObject } from "./registry/registry-do";

export interface Env {
  INBOX_DO: DurableObjectNamespace<InboxDurableObject>;
  REGISTRY_DO: DurableObjectNamespace<RegistryDurableObject>;
  ASSETS?: Fetcher;
  ADMIN_TOKEN?: string;
  RETENTION_DAYS?: string;
  MAX_EVENTS_PER_INBOX?: string;
}
