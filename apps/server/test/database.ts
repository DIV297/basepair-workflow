import { randomBytes } from "node:crypto";
import pg from "pg";
import { config } from "../src/config.ts";
import { createPool, migrate, type Pool } from "../src/db.ts";

/** Creates a throwaway database per test file, so files can run in parallel. */
export async function createTestDatabase(): Promise<{
  pool: Pool;
  url: string;
  drop(): Promise<void>;
}> {
  const name = `test_${randomBytes(6).toString("hex")}`;
  await admin(`CREATE DATABASE ${name}`);
  const url = new URL(config.databaseUrl);
  url.pathname = `/${name}`;
  const pool = createPool(url.href);
  await migrate(pool);
  return {
    pool,
    url: url.href,
    async drop() {
      await pool.end();
      await admin(`DROP DATABASE ${name} WITH (FORCE)`);
    },
  };
}

async function admin(sql: string) {
  const client = new pg.Client({ connectionString: config.databaseUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
