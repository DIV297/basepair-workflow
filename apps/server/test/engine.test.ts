import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  type CreatePipelineInput,
  createPipelineSchema,
  type RunDetail,
  type TaskRun,
} from "@pipeline/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { claimTask, renewLease } from "../src/engine/claim.ts";
import { completeTask } from "../src/engine/complete.ts";
import { recoverLostTasks } from "../src/engine/recover.ts";
import { Worker, type WorkerOptions } from "../src/engine/worker.ts";
import { createPipeline, getRun, queueRun } from "../src/store.ts";
import { createTestDatabase } from "./database.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let workers: Worker[] = [];

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.drop());
beforeEach(() => database.pool.query("TRUNCATE pipelines CASCADE"));
afterEach(async () => {
  await Promise.all(workers.map((worker) => worker.stop()));
  workers = [];
});

type Task = CreatePipelineInput["tasks"][number];
type Simulate = Extract<Task, { type: "simulate" }>;

function simulate(
  name: string,
  dependsOn: string[] = [],
  { durationMs = 0, outcome = "succeed", ...rest }: Partial<Simulate["config"] & Simulate> = {},
): Task {
  return { ...rest, name, dependsOn, type: "simulate", config: { durationMs, outcome } };
}

async function queue(...tasks: Task[]): Promise<string> {
  const input = createPipelineSchema.parse({ name: "test", tasks });
  const pipeline = await createPipeline(database.pool, input);
  return (await queueRun(database.pool, pipeline.id))!.id;
}

function startWorker(options: Partial<WorkerOptions> = {}): Worker {
  const worker = new Worker(database.pool, {
    concurrency: 4,
    leaseMs: 5000,
    pollMs: 10,
    retryDelay: { baseMs: 10, maxMs: 20 },
    ...options,
  });
  workers.push(worker);
  worker.start();
  return worker;
}

const load = async (runId: string) => (await getRun(database.pool, runId))!;

async function finished(runId: string): Promise<RunDetail> {
  return vi.waitFor(
    async () => {
      const run = await load(runId);
      expect(run.finishedAt).not.toBeNull();
      return run;
    },
    { timeout: 4000, interval: 15 },
  );
}

const byName = (run: RunDetail) =>
  Object.fromEntries(run.tasks.map((task) => [task.name, task])) as Record<string, TaskRun>;
const statuses = (run: RunDetail) =>
  Object.fromEntries(run.tasks.map((task) => [task.name, task.status]));
const expireLeases = () =>
  database.pool.query(
    "UPDATE task_runs SET lease_expires_at = now() - interval '1 second' WHERE status = 'running'",
  );

describe("scheduling", () => {
  it("respects dependencies and overlaps independent tasks", async () => {
    const id = await queue(
      simulate("last", ["left", "right"]),
      simulate("left", ["first"], { durationMs: 150 }),
      simulate("right", ["first"], { durationMs: 150 }),
      simulate("first"),
    );
    startWorker();
    const run = await finished(id);
    expect(run.status).toBe("succeeded");

    const { first, left, right, last } = byName(run);
    expect(left!.startedAt! >= first!.finishedAt!).toBe(true);
    expect(right!.startedAt! >= first!.finishedAt!).toBe(true);
    expect(left!.startedAt! < right!.finishedAt!).toBe(true);
    expect(right!.startedAt! < left!.finishedAt!).toBe(true);
    expect(last!.startedAt! >= left!.finishedAt!).toBe(true);
    expect(last!.startedAt! >= right!.finishedAt!).toBe(true);
  });

  it("gives each task to only one of many concurrent claimers", async () => {
    await queue(...Array.from({ length: 20 }, (_, i) => simulate(`t${i}`)));
    const claims = await Promise.all(
      Array.from({ length: 40 }, () => claimTask(database.pool, 5000)),
    );
    const ids = claims.filter((claim) => claim !== null).map((claim) => claim.id);
    expect(new Set(ids).size).toBe(ids.length);
    // SKIP LOCKED may leave a claimer empty-handed, but never strands a task.
    while (await claimTask(database.pool, 5000)) ids.push("later");
    expect(ids).toHaveLength(20);
  });

  it("finishes the run when its last tasks complete at the same moment", async () => {
    for (let round = 0; round < 10; round++) {
      const id = await queue(...Array.from({ length: 5 }, (_, i) => simulate(`t${i}`)));
      const claims = [];
      for (let i = 0; i < 5; i++) claims.push((await claimTask(database.pool, 5000))!);
      await Promise.all(
        claims.map((claim) => completeTask(database.pool, claim, { ok: true, output: "" })),
      );
      expect((await load(id)).status).toBe("succeeded");
    }
  });
});

describe("failure", () => {
  it("skips every descendant, finishes other branches, and fails the run", async () => {
    const id = await queue(
      simulate("bad", [], { outcome: "fail" }),
      simulate("child", ["bad"]),
      simulate("grandchild", ["child", "good"]),
      simulate("good", [], { durationMs: 50 }),
      simulate("after good", ["good"]),
    );
    startWorker();
    const run = await finished(id);
    expect(run.status).toBe("failed");
    expect(statuses(run)).toEqual({
      bad: "failed",
      child: "skipped",
      grandchild: "skipped",
      good: "succeeded",
      "after good": "succeeded",
    });
    const tasks = byName(run);
    expect(tasks.bad!.error).toBe("Simulated failure");
    expect(tasks.grandchild!.error).toBe('Skipped because "bad" failed');
    expect(tasks.grandchild!.startedAt).toBeNull();
  });

  it("retries, then runs dependants once an attempt succeeds", async () => {
    const id = await queue(
      simulate("flaky", [], { outcome: "flaky", maxAttempts: 3 }),
      simulate("next", ["flaky"]),
    );
    startWorker();
    const run = await finished(id);
    expect(run.status).toBe("succeeded");
    expect(byName(run).flaky).toMatchObject({
      status: "succeeded",
      attempt: 2,
      error: "Simulated failure on attempt 1",
    });
  });

  it("fails once attempts run out", async () => {
    const id = await queue(simulate("bad", [], { outcome: "fail", maxAttempts: 3 }));
    startWorker();
    expect(byName(await finished(id)).bad).toMatchObject({ status: "failed", attempt: 3 });
  });

  it("times out a slow task", async () => {
    const id = await queue(simulate("slow", [], { durationMs: 60_000, timeoutMs: 100 }));
    startWorker();
    expect(byName(await finished(id)).slow!.error).toBe("Timed out after 100 ms");
  });
});

describe("lost workers", () => {
  it("retries a lost task and rejects the original worker's late result", async () => {
    const id = await queue(simulate("a", [], { maxAttempts: 2 }));
    const stale = (await claimTask(database.pool, 5000))!;
    expect(await recoverLostTasks(database.pool)).toBe(0);
    await expireLeases();
    const swept = await Promise.all([
      recoverLostTasks(database.pool, { baseMs: 0, maxMs: 0 }),
      recoverLostTasks(database.pool, { baseMs: 0, maxMs: 0 }),
    ]);
    expect(swept.sort()).toEqual([0, 1]);

    const current = (await claimTask(database.pool, 5000))!;
    expect(current.attempt).toBe(2);
    expect(await renewLease(database.pool, stale, 5000)).toBe(false);
    expect(await completeTask(database.pool, stale, { ok: false, error: "late" })).toBe(false);
    expect((await load(id)).tasks[0]!.status).toBe("running");

    expect(await completeTask(database.pool, current, { ok: true, output: "done" })).toBe(true);
    expect((await load(id)).status).toBe("succeeded");
  });

  it("fails a lost task that has no attempts left instead of repeating it", async () => {
    const id = await queue(simulate("a"), simulate("b", ["a"]));
    await claimTask(database.pool, 5000);
    await expireLeases();
    startWorker();
    const run = await finished(id);
    expect(statuses(run)).toEqual({ a: "failed", b: "skipped" });
    expect(run.tasks[0]!.error).toContain("stopped responding");
  });

  it("keeps the lease of a task that outlasts it", async () => {
    const id = await queue(simulate("long", [], { durationMs: 900 }));
    startWorker({ leaseMs: 300 });
    startWorker({ leaseMs: 300 });
    expect(byName(await finished(id)).long).toMatchObject({ status: "succeeded", attempt: 1 });
  });

  it("records interrupted tasks when shutting down", async () => {
    const id = await queue(simulate("long", [], { durationMs: 60_000 }));
    const worker = startWorker();
    await vi.waitFor(async () => expect((await load(id)).status).toBe("running"));
    await worker.stop(50);
    const run = await load(id);
    expect(run.status).toBe("failed");
    expect(run.tasks[0]!.error).toContain("shut down");
  });
});

describe("http tasks", () => {
  let url: string;
  const server = createServer((req, res) => {
    if (req.url === "/binary") return void res.end(Buffer.from([65, 0, 66]));
    if (req.url === "/large") return void res.end("x".repeat(100_000));
    if (req.url === "/error") return void res.writeHead(503).end("overloaded");
    if (req.url === "/hang") return;
    req.pipe(res);
  });
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const http = (name: string, path: string, rest: Partial<Task> = {}): Task =>
    ({ name, type: "http", config: { method: "GET", url: url + path }, ...rest }) as Task;

  it("stores the response, or a readable reason for the failure", async () => {
    const id = await queue(
      http("echo", "/", { config: { method: "POST", url, body: "hello" } }),
      http("binary", "/binary"),
      http("large", "/large"),
      http("error", "/error"),
      http("hang", "/hang", { timeoutMs: 100 }),
      http("refused", "", { config: { method: "GET", url: "http://localhost:1" } }),
    );
    startWorker();
    const tasks = byName(await finished(id));
    expect(tasks.echo!.output).toBe("HTTP 200 OK\nhello");
    expect(tasks.binary).toMatchObject({ status: "succeeded", output: "HTTP 200 OK\nA\uFFFDB" });
    expect(tasks.large!.output!.length).toBeLessThan(4200);
    expect(tasks.error).toMatchObject({
      status: "failed",
      error: "HTTP 503 Service Unavailable\noverloaded",
    });
    expect(tasks.hang!.error).toBe("Timed out after 100 ms");
    expect(tasks.refused).toMatchObject({ status: "failed" });
    expect(tasks.refused!.error).toMatch(/ECONNREFUSED|failed/);
  });
});
