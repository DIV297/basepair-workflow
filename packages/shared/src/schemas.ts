import { z } from "zod";
import { findCycle } from "./graph.ts";

export const MAX_TASKS = 100;

/** An integer whose every violation, including a blank field, reads the same. */
const integer = (min: number, max: number, error: string) =>
  z.number({ error }).int({ error }).min(min, { error }).max(max, { error });

const simulateConfig = z.object({
  durationMs: integer(0, 600_000, "Must be between 0 and 600 seconds"),
  /** `flaky` fails the first `failAttempts` attempts and then succeeds. */
  outcome: z.enum(["succeed", "fail", "flaky"]),
  failAttempts: integer(1, 10, "Must be between 1 and 10").default(1),
});

const httpConfig = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  url: z.url({ protocol: /^https?$/, error: "Enter a valid http(s) URL" }).max(2000),
  body: z.string().max(10_000).optional(),
});

const taskBase = z.object({
  name: z.string().trim().min(1, "Task name is required").max(60),
  dependsOn: z.array(z.string().trim()).max(MAX_TASKS).default([]),
  maxAttempts: integer(1, 10, "Must be between 1 and 10").default(1),
  timeoutMs: integer(100, 600_000, "Must be between 0.1 and 600 seconds").default(30_000),
});

export const taskSchema = z.discriminatedUnion("type", [
  taskBase.extend({ type: z.literal("simulate"), config: simulateConfig }),
  taskBase.extend({ type: z.literal("http"), config: httpConfig }),
]);

export const createPipelineSchema = z
  .object({
    name: z.string().trim().min(1, "Pipeline name is required").max(100),
    description: z.string().trim().max(500).default(""),
    tasks: z.array(taskSchema).min(1, "Add at least one task").max(MAX_TASKS),
  })
  .superRefine(({ tasks }, ctx) => {
    const names = new Set<string>();
    tasks.forEach((task, index) => {
      if (names.has(task.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["tasks", index, "name"],
          message: `Another task is already called "${task.name}"`,
        });
      }
      names.add(task.name);
    });

    let referencesValid = true;
    tasks.forEach((task, index) => {
      const problem = dependencyProblem(task, names);
      if (problem) {
        referencesValid = false;
        ctx.addIssue({ code: "custom", path: ["tasks", index, "dependsOn"], message: problem });
      }
    });

    // With broken references or duplicate names a cycle report would mislead.
    if (!referencesValid || names.size !== tasks.length) return;
    const cycle = findCycle(tasks);
    if (cycle) {
      ctx.addIssue({
        code: "custom",
        path: ["tasks"],
        message: `Tasks depend on each other in a cycle: ${cycle.join(" → ")}`,
      });
    }
  });

function dependencyProblem(
  task: { name: string; dependsOn: string[] },
  names: Set<string>,
): string | null {
  if (task.dependsOn.includes(task.name)) return "A task cannot depend on itself";
  const unknown = task.dependsOn.find((name) => !names.has(name));
  if (unknown !== undefined) return `Unknown task "${unknown}"`;
  if (new Set(task.dependsOn).size !== task.dependsOn.length) return "Duplicate dependency";
  return null;
}

export type TaskDefinition = z.output<typeof taskSchema>;
export type TaskType = TaskDefinition["type"];
export type TaskConfig<T extends TaskType> = Extract<TaskDefinition, { type: T }>["config"];
export type CreatePipelineInput = z.input<typeof createPipelineSchema>;
