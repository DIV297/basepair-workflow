import type pg from "pg";
import { type Pool, transaction } from "../db.ts";
import { notifyRunChanged } from "../notifications.ts";
import type { ClaimedTask } from "./claim.ts";

export type TaskResult = { ok: true; output: string } | { ok: false; error: string };

export interface RetryDelay {
  baseMs: number;
  maxMs: number;
}

export const DEFAULT_RETRY_DELAY: RetryDelay = { baseMs: 1000, maxMs: 30_000 };

/**
 * Records the result of one attempt and everything that follows from it, in a
 * single transaction: retry, skipped descendants, and the run's final status.
 *
 * Returns false, changing nothing, if the lease has since been lost.
 */
export async function completeTask(
  pool: Pool,
  task: Pick<ClaimedTask, "id" | "runId" | "leaseToken">,
  result: TaskResult,
  retryDelay: RetryDelay = DEFAULT_RETRY_DELAY,
): Promise<boolean> {
  return transaction(pool, async (client) => {
    // Completions within a run take turns. Otherwise two final tasks could each
    // see the other still running, and neither would finish the run.
    const run = await client.query<{ pipeline_id: string }>(
      "SELECT pipeline_id FROM runs WHERE id = $1 FOR UPDATE",
      [task.runId],
    );
    if (!run.rows[0]) return false;

    const recorded = result.ok
      ? await recordSuccess(client, task, result.output)
      : await recordFailure(client, task, result.error, retryDelay);
    if (!recorded) return false;

    await finishRunIfDone(client, task.runId);
    await notifyRunChanged(client, {
      runId: task.runId,
      pipelineId: run.rows[0].pipeline_id,
    });
    return true;
  });
}

type TaskRef = Pick<ClaimedTask, "id" | "runId" | "leaseToken">;

async function recordSuccess(client: pg.PoolClient, task: TaskRef, output: string) {
  const { rowCount } = await client.query(
    `UPDATE task_runs
     SET status = 'succeeded', output = $3, finished_at = clock_timestamp(),
         lease_token = NULL, lease_expires_at = NULL
     WHERE id = $1 AND lease_token = $2`,
    [task.id, task.leaseToken, storable(output)],
  );
  return rowCount === 1;
}

async function recordFailure(
  client: pg.PoolClient,
  task: TaskRef,
  error: string,
  { baseMs, maxMs }: RetryDelay,
) {
  const { rows } = await client.query<{ status: string }>(
    `UPDATE task_runs
     SET status = CASE WHEN attempt < max_attempts THEN 'pending' ELSE 'failed' END,
         available_at = clock_timestamp()
           + least($4 * 2 ^ (attempt - 1), $5) * interval '1 millisecond',
         error = $3, finished_at = clock_timestamp(),
         lease_token = NULL, lease_expires_at = NULL
     WHERE id = $1 AND lease_token = $2
     RETURNING status`,
    [task.id, task.leaseToken, storable(error), baseMs, maxMs],
  );
  if (!rows[0]) return false;
  if (rows[0].status === "failed") await skipDescendants(client, task);
  return true;
}

/** Tasks that can no longer run are closed out explicitly, never left pending. */
async function skipDescendants(client: pg.PoolClient, task: TaskRef) {
  await client.query(
    `WITH RECURSIVE descendants AS (
       SELECT child.id, child.name, failed.name AS cause
       FROM task_runs failed
       JOIN task_runs child ON child.run_id = failed.run_id
                           AND failed.name = ANY (child.depends_on)
       WHERE failed.id = $1
       UNION
       SELECT child.id, child.name, parent.cause
       FROM descendants parent
       JOIN task_runs child ON child.run_id = $2 AND parent.name = ANY (child.depends_on)
     )
     UPDATE task_runs t
     SET status = 'skipped', error = format('Skipped because "%s" failed', d.cause)
     FROM descendants d
     WHERE t.id = d.id AND t.status = 'pending'`,
    [task.id, task.runId],
  );
}

async function finishRunIfDone(client: pg.PoolClient, runId: string) {
  await client.query(
    `UPDATE runs
     SET finished_at = clock_timestamp(),
         status = CASE WHEN EXISTS (
           SELECT 1 FROM task_runs WHERE run_id = $1 AND status <> 'succeeded'
         ) THEN 'failed' ELSE 'succeeded' END
     WHERE id = $1 AND NOT EXISTS (
       SELECT 1 FROM task_runs WHERE run_id = $1 AND status IN ('pending', 'running')
     )`,
    [runId],
  );
}

/** Postgres text cannot hold NUL, which a binary HTTP response may contain. */
function storable(text: string): string {
  return text.replaceAll("\u0000", "\uFFFD");
}
