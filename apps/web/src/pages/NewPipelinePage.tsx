import { type CreatePipelineInput, createPipelineSchema, MAX_TASKS } from "@pipeline/shared";
import { type SubmitEvent, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCreatePipeline } from "../api.ts";
import { Field } from "../components/Field.tsx";
import { type TaskDraft, TaskEditor } from "../components/TaskEditor.tsx";
import { TaskGraph } from "../components/TaskGraph.tsx";

let nextId = 1;
const newTask = (): TaskDraft => ({
  id: `task-${nextId++}`,
  name: "",
  dependsOn: [],
  type: "simulate",
  maxAttempts: "1",
  timeoutSeconds: "30",
  durationSeconds: "2",
  outcome: "succeed",
  failAttempts: "1",
  method: "GET",
  url: "",
  body: "",
});

/** Blank becomes NaN, not 0, so that validation catches it. */
const toNumber = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const toMs = (seconds: string) => Math.round(toNumber(seconds) * 1000);

function toInput(name: string, description: string, drafts: TaskDraft[]): CreatePipelineInput {
  const names = new Map(drafts.map((draft) => [draft.id, draft.name.trim()]));
  return {
    name,
    description,
    tasks: drafts.map((draft) => {
      const base = {
        name: draft.name,
        dependsOn: draft.dependsOn.map((id) => names.get(id)!),
        maxAttempts: toNumber(draft.maxAttempts),
        timeoutMs: toMs(draft.timeoutSeconds),
      };
      if (draft.type === "http") {
        const body = draft.method === "GET" ? undefined : draft.body || undefined;
        return {
          ...base,
          type: "http",
          config: { method: draft.method, url: draft.url.trim(), body },
        };
      }
      return {
        ...base,
        type: "simulate",
        config: {
          durationMs: toMs(draft.durationSeconds),
          outcome: draft.outcome,
          ...(draft.outcome === "flaky" && { failAttempts: toNumber(draft.failAttempts) }),
        },
      };
    }),
  };
}

export function NewPipelinePage() {
  const navigate = useNavigate();
  const create = useCreatePipeline();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tasks, setTasks] = useState(() => [newTask()]);
  const [submitted, setSubmitted] = useState(false);

  // The server applies this same schema, so the form cannot drift from the API.
  const validation = useMemo(
    () => createPipelineSchema.safeParse(toInput(name, description, tasks)),
    [name, description, tasks],
  );
  const errors = new Map<string, string>();
  if (submitted && !validation.success) {
    for (const { path, message } of validation.error.issues) errors.set(path.join("."), message);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!validation.success) return;
    create.mutate(validation.data, { onSuccess: ({ id }) => navigate(`/pipelines/${id}`) });
  }

  function removeTask(id: string) {
    setTasks((current) =>
      current
        .filter((task) => task.id !== id)
        .map((task) => ({ ...task, dependsOn: task.dependsOn.filter((other) => other !== id) })),
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <nav className="crumbs">
        <Link to="/">Pipelines</Link>
      </nav>
      <div className="page-head">
        <h1>New pipeline</h1>
        <button type="submit" className="primary" disabled={create.isPending}>
          Create pipeline
        </button>
      </div>
      {(create.error || errors.size > 0) && (
        <p className="banner" role="alert">
          {create.error?.message ?? errors.get("tasks") ?? "Fix the highlighted fields to continue."}
        </p>
      )}
      <div className="builder">
        <div>
          <div className="card">
            <Field label="Pipeline name" error={errors.get("name")}>
              <input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
            </Field>
            <Field label="Description (optional)" error={errors.get("description")}>
              <input value={description} onChange={(event) => setDescription(event.target.value)} />
            </Field>
          </div>
          <h2>Tasks</h2>
          {tasks.map((task, index) => (
            <TaskEditor
              key={task.id}
              task={task}
              number={index + 1}
              allTasks={tasks}
              errorFor={(field) => errors.get(`tasks.${index}.${field}`)}
              onChange={(changes) =>
                setTasks((current) =>
                  current.map((other) => (other.id === task.id ? { ...other, ...changes } : other)),
                )
              }
              onRemove={tasks.length > 1 ? () => removeTask(task.id) : undefined}
            />
          ))}
          <button
            type="button"
            disabled={tasks.length >= MAX_TASKS}
            onClick={() => setTasks((current) => [...current, newTask()])}
          >
            Add task
          </button>
        </div>
        <div className="preview">
          <h2>Preview</h2>
          <TaskGraph tasks={tasks} />
        </div>
      </div>
    </form>
  );
}
