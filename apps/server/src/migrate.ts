import { config } from "./config.ts";
import { createPool, migrate } from "./db.ts";

const pool = createPool(config.databaseUrl);
await migrate(pool);
await pool.end();
