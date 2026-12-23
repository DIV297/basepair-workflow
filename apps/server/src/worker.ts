import { config } from "./config.ts";
import { createPool } from "./db.ts";
import { Worker } from "./engine/worker.ts";

// Must stay below stop_grace_period in docker-compose.yml.
const SHUTDOWN_GRACE_MS = 20_000;

const pool = createPool(config.databaseUrl);
const worker = new Worker(pool, { concurrency: config.concurrency, leaseMs: config.leaseMs });
worker.start();
console.log(`Worker started with concurrency ${config.concurrency}`);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    console.log("Worker stopping");
    await worker.stop(SHUTDOWN_GRACE_MS);
    await pool.end();
  });
}
