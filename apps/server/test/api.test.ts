import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { ApiError, PipelineDetail, PipelineSummary, RunDetail } from "@pipeline/shared";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { listenForRunChanges, type RunListener } from "../src/notifications.ts";
import { EventStream } from "../src/routes/events.ts";
import { createTestDatabase } from "./database.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let server: Server;
let base: string;
let listener: RunListener;

beforeAll(async () => {
  database = await createTestDatabase();
  const events = new EventStream();
  listener = listenForRunChanges(database.url, {
    onChange: (event) => events.runChanged(event),
    onListening: () => events.disconnectAll(),
  });
  server = createApp({ pool: database.pool, events }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});

afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await listener.close();
  await database.drop();
});

const simulate = (name: string, dependsOn: string[] = []) => ({
  name,
  dependsOn,
  type: "simulate",
  config: { durationMs: 0, outcome: "succeed" },
});

async function request<T>(path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
}

it("creates a pipeline, queues it, and reports the run", async () => {
  const tasks = [simulate("a"), simulate("b", ["a"])];
  const created = await request<{ id: string }>("/pipelines", { name: "Demo", tasks });
  expect(created.status).toBe(201);
  const path = `/pipelines/${created.body.id}`;

  expect((await request<PipelineSummary[]>("/pipelines")).body).toMatchObject([
    { name: "Demo", taskCount: 2, latestRun: null },
  ]);

  const queued = await request<{ id: string }>(`${path}/runs`, {});
  expect(queued.status).toBe(201);

  const run = (await request<RunDetail>(`/runs/${queued.body.id}`)).body;
  expect(run).toMatchObject({ status: "queued", pipelineName: "Demo", startedAt: null });
  expect(run.tasks).toMatchObject([
    { name: "a", status: "pending", dependsOn: [], retryAt: null },
    { name: "b", status: "pending", dependsOn: ["a"] },
  ]);
  expect((await request<PipelineSummary[]>("/pipelines")).body[0]?.latestRun).toMatchObject({
    id: queued.body.id,
    status: "queued",
  });
  expect((await request<PipelineDetail>(path)).body.runs).toHaveLength(1);
});

it("rejects a cycle with a readable error and stores nothing", async () => {
  const before = (await request<PipelineSummary[]>("/pipelines")).body.length;
  const { status, body } = await request<ApiError>("/pipelines", {
    name: "Loop",
    tasks: [simulate("a", ["b"]), simulate("b", ["a"])],
  });
  expect(status).toBe(400);
  expect(body.error.message).toContain("a → b → a");
  expect((await request<PipelineSummary[]>("/pipelines")).body).toHaveLength(before);
});

it("answers 404 for unknown and malformed ids", async () => {
  const unknown = "00000000-0000-4000-8000-000000000000";
  for (const path of [`/pipelines/${unknown}`, `/runs/${unknown}`, "/runs/nope", "/nope"]) {
    expect((await request(path)).status, path).toBe(404);
  }
  expect((await request(`/pipelines/${unknown}/runs`, {})).status).toBe(404);
});

it("answers 400, not 500, for text Postgres cannot store", async () => {
  const response = await request("/pipelines", { name: "a\u0000b", tasks: [simulate("a")] });
  expect(response.status).toBe(400);
});

/** Reads an event stream until it contains `text` or ends. */
async function readUntil(response: Response, text: string): Promise<string> {
  let received = "";
  const decoder = new TextDecoder();
  for await (const chunk of response.body!) {
    received += decoder.decode(chunk, { stream: true });
    if (received.includes(text)) break;
  }
  return received;
}

it("pushes run changes, and drops browsers after missing some so they resync", async () => {
  const { body: pipeline } = await request<{ id: string }>("/pipelines", {
    name: "Live",
    tasks: [simulate("a")],
  });
  const stream = await fetch(`${base}/events`);
  const { body: run } = await request<{ id: string }>(`/pipelines/${pipeline.id}/runs`, {});
  const received = await readUntil(stream, run.id);
  expect(received).toContain("event: run");
  expect(received).toContain(pipeline.id);

  const second = await fetch(`${base}/events`);
  await database.pool.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
     WHERE datname = current_database() AND query LIKE 'LISTEN%'`,
  );
  // Resolves only because the server ends the stream once it is listening again.
  await readUntil(second, "never sent");
});
