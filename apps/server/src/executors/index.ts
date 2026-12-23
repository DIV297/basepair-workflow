import type { TaskConfig, TaskType } from "@pipeline/shared";
import { http } from "./http.ts";
import { simulate } from "./simulate.ts";

export interface ExecutionContext {
  /** 1 for the first attempt. */
  attempt: number;
  /** Aborts on timeout, lost lease or worker shutdown. */
  signal: AbortSignal;
}

/** Resolves with the task's output, or rejects with an error to show the user. */
export type Executor<T extends TaskType> = (
  config: TaskConfig<T>,
  context: ExecutionContext,
) => Promise<string>;

/** To add a task type, add its schema to the shared package and its executor here. */
const executors: { [T in TaskType]: Executor<T> } = { simulate, http };

export function execute(
  type: TaskType,
  config: TaskConfig<TaskType>,
  context: ExecutionContext,
): Promise<string> {
  const executor = executors[type] as Executor<TaskType> | undefined;
  if (!executor) return Promise.reject(new Error(`Unknown task type "${type}"`));
  return executor(config, context);
}
