import { setTimeout as sleep } from "node:timers/promises";
import type { Pool } from "../db.ts";
import { execute } from "../executors/index.ts";
import { type ClaimedTask, claimTask, renewLease } from "./claim.ts";
import { completeTask, type RetryDelay, type TaskResult } from "./complete.ts";
import { recoverLostTasks } from "./recover.ts";

export interface WorkerOptions {
  concurrency: number;
  leaseMs: number;
  pollMs?: number;
  retryDelay?: RetryDelay;
}

const RECORD_ATTEMPTS = 5;

export class Worker {
  readonly #pool: Pool;
  readonly #options: WorkerOptions;
  readonly #active = new Set<Promise<void>>();
  readonly #shutdown = new AbortController();
  #stopping = false;
  readonly #sleepers = new Set<() => void>();
  #loops: Promise<unknown> | undefined;

  constructor(pool: Pool, options: WorkerOptions) {
    this.#pool = pool;
    this.#options = options;
  }

  start(): void {
    this.#loops ??= Promise.all([this.#claimLoop(), this.#recoverLoop()]);
  }

  /** Stops claiming, lets running tasks finish within the grace period, then aborts them. */
  async stop(graceMs = 0): Promise<void> {
    this.#stopping = true;
    this.#wake();
    const timer = setTimeout(
      () => this.#shutdown.abort(new Error("The worker shut down before this task finished")),
      graceMs,
    );
    await this.#loops;
    await Promise.all(this.#active);
    clearTimeout(timer);
  }

  async #claimLoop() {
    while (!this.#stopping) {
      const task =
        this.#active.size < this.#options.concurrency
          ? await this.#guard("Claiming a task", () =>
              claimTask(this.#pool, this.#options.leaseMs),
            )
          : null;
      if (task) {
        const work = this.#run(task).finally(() => {
          this.#active.delete(work);
          // A slot is free and dependants may be ready, so look again now.
          this.#wake();
        });
        this.#active.add(work);
      } else {
        await this.#idle(this.#options.pollMs ?? 500);
      }
    }
  }

  async #recoverLoop() {
    while (!this.#stopping) {
      await this.#guard("Recovering lost tasks", () =>
        recoverLostTasks(this.#pool, this.#options.retryDelay),
      );
      await this.#idle(this.#options.leaseMs / 3);
    }
  }

  /** Waits, unless woken early. */
  async #idle(ms: number) {
    if (this.#stopping) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#sleepers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.#sleepers.add(done);
    });
  }

  #wake() {
    for (const done of this.#sleepers) done();
  }

  async #run(task: ClaimedTask): Promise<void> {
    const lostLease = new AbortController();
    const heartbeat = setInterval(async () => {
      const renewed = await this.#guard("Renewing a lease", () =>
        renewLease(this.#pool, task, this.#options.leaseMs),
      );
      if (renewed === false) lostLease.abort(new Error("Lease lost"));
    }, this.#options.leaseMs / 3);

    try {
      const signal = AbortSignal.any([this.#shutdown.signal, lostLease.signal]);
      const result = await attempt(task, signal);
      if (!lostLease.signal.aborted) await this.#record(task, result);
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Rides out brief database outages; after that the lease lapses and is recovered. */
  async #record(task: ClaimedTask, result: TaskResult) {
    for (let tries = 1; tries <= RECORD_ATTEMPTS; tries++) {
      const recorded = await this.#guard(`Recording "${task.name}"`, () =>
        completeTask(this.#pool, task, result, this.#options.retryDelay),
      );
      if (recorded !== null) return;
      await sleep(500 * tries);
    }
  }

  /** The loops must outlive any single database error. */
  async #guard<T>(action: string, work: () => Promise<T>): Promise<T | null> {
    try {
      return await work();
    } catch (error) {
      console.error(`${action} failed:`, error instanceof Error ? error.message : error);
      return null;
    }
  }
}

/** Runs one attempt. Never rejects: every way to fail becomes a result. */
async function attempt(task: ClaimedTask, stopped: AbortSignal): Promise<TaskResult> {
  const timeout = new AbortController();
  const timer = setTimeout(
    () => timeout.abort(new Error(`Timed out after ${task.timeoutMs} ms`)),
    task.timeoutMs,
  );
  const signal = AbortSignal.any([stopped, timeout.signal]);
  // Raced so that an executor which ignores its signal still cannot hang the task.
  const aborted = new Promise<never>((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  try {
    const context = { attempt: task.attempt, signal };
    const output = await Promise.race([execute(task.type, task.config, context), aborted]);
    return { ok: true, output };
  } catch (error) {
    const reason = signal.aborted ? signal.reason : error;
    return { ok: false, error: reason instanceof Error ? reason.message : String(reason) };
  } finally {
    clearTimeout(timer);
  }
}
