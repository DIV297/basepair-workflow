import type { RunChangedEvent } from "@pipeline/shared";
import pg from "pg";
import type { Queryable } from "./db.ts";

const CHANNEL = "run_changed";
const RECONNECT_MS = 1000;

/** Inside a transaction, Postgres delivers this only if the transaction commits. */
export async function notifyRunChanged(db: Queryable, event: RunChangedEvent): Promise<void> {
  await db.query("SELECT pg_notify($1, $2)", [CHANNEL, JSON.stringify(event)]);
}

export interface RunListener {
  close(): Promise<void>;
}

/**
 * Listens on a dedicated connection and reconnects if it drops. Postgres does
 * not replay missed notifications, so `onReconnect` lets callers resync.
 */
export function listenForRunChanges(
  connectionString: string,
  handlers: { onChange(event: RunChangedEvent): void; onReconnect(): void },
): RunListener {
  let client: pg.Client | undefined;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  let hasConnected = false;

  async function connect() {
    const next = new pg.Client({ connectionString, keepAlive: true });
    client = next;
    let retryScheduled = false;
    const retry = (error?: Error) => {
      if (closed || retryScheduled) return;
      retryScheduled = true;
      console.error("Notification listener lost its connection:", error?.message ?? "closed");
      next.end().catch(() => {});
      timer = setTimeout(connect, RECONNECT_MS);
    };
    next.on("error", retry);
    next.on("end", () => retry());
    next.on("notification", ({ payload }) => {
      if (payload) handlers.onChange(JSON.parse(payload) as RunChangedEvent);
    });
    try {
      await next.connect();
      await next.query(`LISTEN ${CHANNEL}`);
      if (hasConnected) handlers.onReconnect();
      hasConnected = true;
    } catch (error) {
      retry(error as Error);
    }
  }

  void connect();
  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      await client?.end().catch(() => {});
    },
  };
}
