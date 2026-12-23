import type { TaskDefinition, TaskType } from "./schemas.ts";

export type RunStatus = "queued" | "running" | "succeeded" | "failed";
export type TaskStatus = "pending" | "running" | "succeeded" | "failed" | "skipped";

/** Timestamps are ISO 8601 strings, as they appear in the JSON responses. */
export interface RunSummary {
  id: string;
  status: RunStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PipelineSummary {
  id: string;
  name: string;
  description: string;
  taskCount: number;
  createdAt: string;
  latestRun: RunSummary | null;
}

export interface PipelineDetail {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  tasks: TaskDefinition[];
  /** Most recent first, capped by the server. */
  runs: RunSummary[];
}

export interface TaskRun {
  id: string;
  name: string;
  type: TaskType;
  dependsOn: string[];
  status: TaskStatus;
  attempt: number;
  maxAttempts: number;
  /** Start and finish of the latest attempt. */
  startedAt: string | null;
  finishedAt: string | null;
  /** While a retry is waiting, when it may start. */
  retryAt: string | null;
  output: string | null;
  /** Error of the latest failed attempt; kept if a later attempt succeeds. */
  error: string | null;
}

export interface RunDetail extends RunSummary {
  pipelineId: string;
  pipelineName: string;
  tasks: TaskRun[];
}

/** Says what changed, never the new state: clients refetch. */
export interface RunChangedEvent {
  runId: string;
  pipelineId: string;
}

export interface ApiError {
  error: {
    message: string;
    issues?: { path: (string | number)[]; message: string }[];
  };
}
