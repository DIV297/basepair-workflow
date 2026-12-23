import { type CreatePipelineInput, createPipelineSchema } from "@pipeline/shared";
import type { Pool } from "./db.ts";
import { createPipeline } from "./store.ts";

type Task = CreatePipelineInput["tasks"][number];

const work = (
  name: string,
  seconds: number,
  dependsOn: string[] = [],
  outcome: "succeed" | "fail" | "flaky" = "succeed",
  maxAttempts = 1,
): Task => ({
  name,
  dependsOn,
  maxAttempts,
  type: "simulate",
  config: { durationMs: seconds * 1000, outcome },
});

const examples = (healthUrl: string): CreatePipelineInput[] => [
  {
    name: "Retry and HTTP",
    description: "One task fails once and is retried, then an HTTP request runs.",
    tasks: [
      work("Warm up cache", 2, [], "flaky", 3),
      {
        name: "Check API health",
        dependsOn: ["Warm up cache"],
        type: "http",
        config: { method: "GET", url: healthUrl },
      },
    ],
  },
  {
    name: "Release with a failing test",
    description: "A failure skips what depends on it while the docs branch carries on.",
    tasks: [
      work("Build", 2),
      work("Unit tests", 2, ["Build"], "fail"),
      work("Deploy", 2, ["Unit tests"]),
      work("Notify team", 1, ["Deploy"]),
      work("Build docs", 3, ["Build"]),
      work("Publish docs", 2, ["Build docs"]),
    ],
  },
  {
    name: "Nightly sales report",
    description: "Two extracts run in parallel, then join.",
    tasks: [
      work("Extract orders", 3),
      work("Extract customers", 5),
      work("Join data", 2, ["Extract orders", "Extract customers"]),
      work("Build charts", 3, ["Join data"]),
      work("Export CSV", 2, ["Join data"]),
      work("Send report", 1, ["Build charts", "Export CSV"]),
    ],
  },
];

/** Gives a new installation something to run. Does nothing once pipelines exist. */
export async function addExamples(pool: Pool, healthUrl: string): Promise<void> {
  const { rows } = await pool.query("SELECT 1 FROM pipelines LIMIT 1");
  if (rows.length > 0) return;
  for (const example of examples(healthUrl)) {
    await createPipeline(pool, createPipelineSchema.parse(example));
  }
  console.log("Added example pipelines");
}
