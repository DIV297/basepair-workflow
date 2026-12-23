CREATE TABLE pipelines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  tasks       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE runs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_id uuid NOT NULL REFERENCES pipelines (id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'queued'
              CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  started_at  timestamptz,
  finished_at timestamptz,
  CHECK ((status IN ('succeeded', 'failed')) = (finished_at IS NOT NULL))
);

CREATE INDEX runs_by_pipeline ON runs (pipeline_id, created_at DESC);

-- One row per task per run, copied from the pipeline when the run is queued.
-- Pending rows are also the work queue.
CREATE TABLE task_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id           uuid NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  position         int NOT NULL,
  name             text NOT NULL,
  type             text NOT NULL,
  config           jsonb NOT NULL,
  depends_on       text[] NOT NULL,
  max_attempts     int NOT NULL,
  timeout_ms       int NOT NULL,
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'running', 'succeeded', 'failed', 'skipped')),
  attempt          int NOT NULL DEFAULT 0,
  available_at     timestamptz NOT NULL DEFAULT now(),
  -- Identifies the claim that owns a running task. Results carrying any other
  -- token are stale and must be ignored.
  lease_token      uuid,
  lease_expires_at timestamptz,
  started_at       timestamptz,
  finished_at      timestamptz,
  output           text,
  error            text,
  UNIQUE (run_id, name),
  CHECK (attempt <= max_attempts),
  CHECK ((status = 'running') = (lease_token IS NOT NULL)),
  CHECK ((status = 'running') = (lease_expires_at IS NOT NULL))
);

CREATE INDEX task_runs_queue ON task_runs (available_at) WHERE status = 'pending';
CREATE INDEX task_runs_leases ON task_runs (lease_expires_at) WHERE status = 'running';
