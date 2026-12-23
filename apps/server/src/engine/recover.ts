import type { Pool } from "../db.ts";
import type { ClaimedTask } from "./claim.ts";
import { completeTask, type RetryDelay } from "./complete.ts";

/**
 * Fails attempts whose worker stopped renewing its lease, so they retry or fail
 * like any other. Several workers may sweep at once: the lease token lets only
 * one of them, or the original worker, settle each attempt.
 */
export async function recoverLostTasks(pool: Pool, retryDelay?: RetryDelay): Promise<number> {
  const { rows } = await pool.query<Pick<ClaimedTask, "id" | "runId" | "leaseToken">>(
    `SELECT id, run_id AS "runId", lease_token AS "leaseToken"
     FROM task_runs WHERE status = 'running' AND lease_expires_at < now()`,
  );
  let recovered = 0;
  for (const task of rows) {
    const error = "The worker running this task stopped responding";
    if (await completeTask(pool, task, { ok: false, error }, retryDelay)) recovered++;
  }
  return recovered;
}
