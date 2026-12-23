import type { TaskConfig, TaskType } from "@pipeline/shared";
import { type Pool, transaction } from "../db.ts";
import { notifyRunChanged } from "../notifications.ts";

export interface ClaimedTask {
  id: string;
  runId: string;
  name: string;
  type: TaskType;
  config: TaskConfig<TaskType>;
  attempt: number;
  timeoutMs: number;
  leaseToken: string;
}

/**
 * Takes the oldest task that is ready to run, or returns null.
 *
 * SKIP LOCKED makes concurrent workers pick different tasks instead of queueing
 * behind each other. The claim is a lease: it lapses unless renewed, so work
 * held by a crashed worker is eventually recovered.
 */
export async function claimTask(pool: Pool, leaseMs: number): Promise<ClaimedTask | null> {
  return transaction(pool, async (client) => {
    const { rows } = await client.query<ClaimedTask>(
      `WITH next AS (
         SELECT id FROM task_runs t
         WHERE status = 'pending'
           AND available_at <= now()
           AND NOT EXISTS (
             SELECT 1 FROM task_runs dependency
             WHERE dependency.run_id = t.run_id
               AND dependency.name = ANY (t.depends_on)
               AND dependency.status <> 'succeeded'
           )
         ORDER BY available_at, run_id, position
         LIMIT 1
         FOR UPDATE OF t SKIP LOCKED
       )
       UPDATE task_runs t
       SET status = 'running',
           attempt = attempt + 1,
           lease_token = gen_random_uuid(),
           lease_expires_at = now() + $1 * interval '1 millisecond',
           started_at = now(),
           finished_at = NULL
       FROM next WHERE t.id = next.id
       RETURNING t.id, run_id AS "runId", name, type, config, attempt,
                 timeout_ms AS "timeoutMs", lease_token AS "leaseToken"`,
      [leaseMs],
    );
    const task = rows[0];
    if (!task) return null;

    await client.query(
      "UPDATE runs SET status = 'running', started_at = now() WHERE id = $1 AND status = 'queued'",
      [task.runId],
    );
    const run = await client.query<{ pipeline_id: string }>(
      "SELECT pipeline_id FROM runs WHERE id = $1",
      [task.runId],
    );
    await notifyRunChanged(client, {
      runId: task.runId,
      pipelineId: run.rows[0]!.pipeline_id,
    });
    return task;
  });
}

/** Returns false when the lease is no longer ours and the work should stop. */
export async function renewLease(
  pool: Pool,
  task: Pick<ClaimedTask, "id" | "leaseToken">,
  leaseMs: number,
): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE task_runs SET lease_expires_at = now() + $3 * interval '1 millisecond'
     WHERE id = $1 AND lease_token = $2`,
    [task.id, task.leaseToken, leaseMs],
  );
  return rowCount === 1;
}
