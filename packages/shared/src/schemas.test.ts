import { describe, expect, it } from "vitest";
import { findCycle } from "./graph.ts";
import { createPipelineSchema } from "./schemas.ts";

const task = (name: string, dependsOn: string[] = []) => ({
  name,
  dependsOn,
  type: "simulate" as const,
  config: { durationMs: 10, outcome: "succeed" as const },
});

function messages(tasks: unknown[]) {
  const result = createPipelineSchema.safeParse({ name: "p", tasks });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe("findCycle", () => {
  it("accepts a diamond, where one task is reached twice", () => {
    expect(
      findCycle([task("a"), task("b", ["a"]), task("c", ["a"]), task("d", ["b", "c"])]),
    ).toBeNull();
  });

  it("reports only the tasks in the cycle, not the path leading to it", () => {
    expect(findCycle([task("start", ["a"]), task("a", ["b"]), task("b", ["a"])])).toEqual([
      "a",
      "b",
      "a",
    ]);
  });
});

describe("createPipelineSchema", () => {
  it("accepts a valid graph and fills in defaults", () => {
    const parsed = createPipelineSchema.parse({ name: " p ", tasks: [task("a"), task("b", ["a"])] });
    expect(parsed.name).toBe("p");
    expect(parsed.tasks[0]).toMatchObject({ maxAttempts: 1, timeoutMs: 30_000 });
  });

  it.each([
    ["no tasks", [], "Add at least one task"],
    ["duplicate names", [task("a"), task("a")], 'Another task is already called "a"'],
    ["unknown dependency", [task("a", ["ghost"])], 'Unknown task "ghost"'],
    ["self dependency", [task("a", ["a"])], "A task cannot depend on itself"],
    [
      "cycle",
      [task("a", ["b"]), task("b", ["a"])],
      "Tasks depend on each other in a cycle: a → b → a",
    ],
  ])("rejects %s", (_label, tasks, message) => {
    expect(messages(tasks)).toEqual([message]);
  });

  it("rejects URLs that are not http(s)", () => {
    const http = { name: "a", type: "http", config: { method: "GET", url: "file:///etc/passwd" } };
    expect(messages([http])).toEqual(["Enter a valid http(s) URL"]);
  });
});
