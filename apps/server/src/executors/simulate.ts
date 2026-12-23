import { setTimeout as sleep } from "node:timers/promises";
import type { Executor } from "./index.ts";

export const simulate: Executor<"simulate"> = async (config, { attempt, signal }) => {
  await sleep(config.durationMs, undefined, { signal });
  if (config.outcome === "fail") throw new Error("Simulated failure");
  if (config.outcome === "flaky" && attempt <= config.failAttempts) {
    throw new Error(`Simulated failure on attempt ${attempt}`);
  }
  return `Finished after ${config.durationMs} ms`;
};
