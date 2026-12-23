import type { TaskConfig, TaskType } from "@pipeline/shared";
import { Field } from "./Field.tsx";

/**
 * Form state for one task. Numbers stay as typed text, and dependencies refer to
 * ids rather than names so that renaming a task does not break them.
 */
export interface TaskDraft {
  id: string;
  name: string;
  dependsOn: string[];
  type: TaskType;
  maxAttempts: string;
  timeoutSeconds: string;
  durationSeconds: string;
  outcome: TaskConfig<"simulate">["outcome"];
  failAttempts: string;
  method: TaskConfig<"http">["method"];
  url: string;
  body: string;
}

interface Props {
  task: TaskDraft;
  number: number;
  allTasks: TaskDraft[];
  errorFor(field: string): string | undefined;
  onChange(changes: Partial<TaskDraft>): void;
  onRemove?: () => void;
}

export function TaskEditor({ task, number, allTasks, errorFor, onChange, onRemove }: Props) {
  const others = allTasks.filter((other) => other.id !== task.id);
  const downstream = findDownstream(task.id, allTasks);
  const dependencyError = errorFor("dependsOn");

  return (
    <fieldset className="card">
      <legend className="visually-hidden">Task {number}</legend>
      <div className="task-head">
        <span className="muted">Task {number}</span>
        {onRemove && (
          <button type="button" className="link" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      <div className="fields">
        <Field label="Task name" error={errorFor("name")}>
          <input value={task.name} onChange={(event) => onChange({ name: event.target.value })} />
        </Field>
        <Field label="Type">
          <select
            value={task.type}
            onChange={(event) => onChange({ type: event.target.value as TaskType })}
          >
            <option value="simulate">Simulated work</option>
            <option value="http">HTTP request</option>
          </select>
        </Field>
      </div>

      {task.type === "simulate" ? (
        <div className="fields">
          <Field label="Duration (seconds)" error={errorFor("config.durationMs")}>
            <input
              type="number"
              min="0"
              step="any"
              value={task.durationSeconds}
              onChange={(event) => onChange({ durationSeconds: event.target.value })}
            />
          </Field>
          <Field label="Outcome">
            <select
              value={task.outcome}
              onChange={(event) =>
                onChange({ outcome: event.target.value as TaskDraft["outcome"] })
              }
            >
              <option value="succeed">Succeeds</option>
              <option value="fail">Always fails</option>
              <option value="flaky">Fails at first, then succeeds</option>
            </select>
          </Field>
          {task.outcome === "flaky" && (
            <Field label="Failures before success" error={errorFor("config.failAttempts")}>
              <input
                type="number"
                min="1"
                value={task.failAttempts}
                onChange={(event) => onChange({ failAttempts: event.target.value })}
              />
            </Field>
          )}
        </div>
      ) : (
        <>
          <div className="fields http">
            <Field label="Method">
              <select
                value={task.method}
                onChange={(event) =>
                  onChange({ method: event.target.value as TaskDraft["method"] })
                }
              >
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((method) => (
                  <option key={method}>{method}</option>
                ))}
              </select>
            </Field>
            <Field label="URL" error={errorFor("config.url")}>
              <input
                type="url"
                placeholder="https://"
                value={task.url}
                onChange={(event) => onChange({ url: event.target.value })}
              />
            </Field>
          </div>
          {task.method !== "GET" && (
            <Field label="Body (optional)" error={errorFor("config.body")}>
              <textarea
                rows={3}
                value={task.body}
                onChange={(event) => onChange({ body: event.target.value })}
              />
            </Field>
          )}
        </>
      )}

      <div className="fields">
        <Field label="Maximum attempts" error={errorFor("maxAttempts")}>
          <input
            type="number"
            min="1"
            max="10"
            value={task.maxAttempts}
            onChange={(event) => onChange({ maxAttempts: event.target.value })}
          />
        </Field>
        <Field label="Timeout (seconds)" error={errorFor("timeoutMs")}>
          <input
            type="number"
            min="0.1"
            step="any"
            value={task.timeoutSeconds}
            onChange={(event) => onChange({ timeoutSeconds: event.target.value })}
          />
        </Field>
      </div>

      {others.length > 0 && (
        <div className="field" role="group" aria-label={`Task ${number} runs after`}>
          <span className="label">Runs after</span>
          <div className="chips">
            {others.map((other) => {
              const circular = downstream.has(other.id);
              return (
                <label
                  key={other.id}
                  className="chip"
                  title={circular ? "Already runs after this task" : undefined}
                >
                  <input
                    type="checkbox"
                    disabled={circular}
                    checked={task.dependsOn.includes(other.id)}
                    onChange={(event) =>
                      onChange({
                        dependsOn: event.target.checked
                          ? [...task.dependsOn, other.id]
                          : task.dependsOn.filter((id) => id !== other.id),
                      })
                    }
                  />
                  {other.name.trim() || `Task ${allTasks.indexOf(other) + 1}`}
                </label>
              );
            })}
          </div>
          {dependencyError && <span className="field-error">{dependencyError}</span>}
        </div>
      )}
    </fieldset>
  );
}

/** Everything that runs after a task. Depending on any of these would form a cycle. */
function findDownstream(id: string, tasks: TaskDraft[]): Set<string> {
  const found = new Set<string>();
  const queue = [id];
  for (const current of queue) {
    for (const task of tasks) {
      if (task.dependsOn.includes(current) && !found.has(task.id)) {
        found.add(task.id);
        queue.push(task.id);
      }
    }
  }
  return found;
}
