import { config } from "./config.ts";
import { createPool, migrate } from "./db.ts";
import { addExamples } from "./examples.ts";

const pool = createPool(config.databaseUrl);
await migrate(pool);
if (config.exampleHealthUrl) await addExamples(pool, config.exampleHealthUrl);
await pool.end();
