import type {
  createPipelineSchema,
  PipelineDetail,
  PipelineSummary,
  RunDetail,
  RunSummary,
  TaskRun,
} from "@pipeline/shared";
import type { z } from "zod";
import { type Pool, type Queryable, transaction } from "./db.ts";
import { notifyRunChanged } from "./notifications.ts";

const RUN_HISTORY_LIMIT = 50;

const RUN_COLUMNS = `
  id, status, created_at AS "createdAt", started_at AS "startedAt", finished_at AS "finishedAt"`;

export async function createPipeline(
  db: Queryable,
  { name, description, tasks }: z.output<typeof createPipelineSchema>,
): Promise<{ id: string }> {
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO pipelines (name, description, tasks) VALUES ($1, $2, $3) RETURNING id",
    [name, description, JSON.stringify(tasks)],
  );
  return rows[0]!;
}

export async function listPipelines(db: Queryable): Promise<PipelineSummary[]> {
  const { rows } = await db.query<Omit<PipelineSummary, "latestRun"> & { runId: string | null } & {
    [K in "status" | "runCreatedAt" | "startedAt" | "finishedAt"]: string | null;
  }>(`
    SELECT p.id, p.name, p.description, p.created_at AS "createdAt",
           jsonb_array_length(p.tasks) AS "taskCount",
           r.id AS "runId", r.status, r.created_at AS "runCreatedAt",
           r.started_at AS "startedAt", r.finished_at AS "finishedAt"
    FROM pipelines p
    LEFT JOIN LATERAL (
      SELECT * FROM runs WHERE pipeline_id = p.id ORDER BY created_at DESC LIMIT 1
    ) r ON true
    ORDER BY p.created_at DESC, p.id`);
  return rows.map(({ runId, status, runCreatedAt, startedAt, finishedAt, ...pipeline }) => ({
    ...pipeline,
    latestRun: runId
      ? ({ id: runId, status, createdAt: runCreatedAt, startedAt, finishedAt } as RunSummary)
      : null,
  }));
}

export async function getPipeline(db: Queryable, id: string): Promise<PipelineDetail | null> {
  const pipeline = await db.query<Omit<PipelineDetail, "runs">>(
    `SELECT id, name, description, tasks, created_at AS "createdAt" FROM pipelines WHERE id = $1`,
    [id],
  );
  if (!pipeline.rows[0]) return null;
  const runs = await db.query<RunSummary>(
    `SELECT ${RUN_COLUMNS} FROM runs WHERE pipeline_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [id, RUN_HISTORY_LIMIT],
  );
  return { ...pipeline.rows[0], runs: runs.rows };
}

/** Copies the definition into the run, so the run stands on its own as a record. */
export async function queueRun(pool: Pool, pipelineId: string): Promise<{ id: string } | null> {
  return transaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO runs (pipeline_id) SELECT id FROM pipelines WHERE id = $1 RETURNING id",
      [pipelineId],
    );
    const run = rows[0];
    if (!run) return null;
    await client.query(
      `INSERT INTO task_runs
         (run_id, position, name, type, config, depends_on, max_attempts, timeout_ms)
       SELECT $1, position, task->>'name', task->>'type', task->'config',
              ARRAY(SELECT jsonb_array_elements_text(task->'dependsOn')),
              (task->>'maxAttempts')::int, (task->>'timeoutMs')::int
       FROM pipelines, jsonb_array_elements(tasks) WITH ORDINALITY AS t (task, position)
       WHERE id = $2`,
      [run.id, pipelineId],
    );
    await notifyRunChanged(client, { runId: run.id, pipelineId });
    return run;
  });
}

export async function getRun(pool: Pool, id: string): Promise<RunDetail | null> {
  return transaction(pool, async (client) => {
    // One snapshot for both reads, so the run and its tasks always agree.
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    const run = await client.query<Omit<RunDetail, "tasks">>(
      `SELECT r.id, r.status, r.created_at AS "createdAt", r.started_at AS "startedAt",
              r.finished_at AS "finishedAt", p.id AS "pipelineId", p.name AS "pipelineName"
       FROM runs r JOIN pipelines p ON p.id = r.pipeline_id WHERE r.id = $1`,
      [id],
    );
    if (!run.rows[0]) return null;
    const tasks = await client.query<TaskRun>(
      `SELECT id, name, type, depends_on AS "dependsOn", status, attempt,
              max_attempts AS "maxAttempts", started_at AS "startedAt",
              finished_at AS "finishedAt", output, error,
              CASE WHEN status = 'pending' AND attempt > 0 THEN available_at END AS "retryAt"
       FROM task_runs WHERE run_id = $1 ORDER BY position`,
      [id],
    );
    return { ...run.rows[0], tasks: tasks.rows };
  });
}
