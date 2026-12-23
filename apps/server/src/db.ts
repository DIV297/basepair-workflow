import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

// Hand timestamps out as ISO strings, the form the API returns them in.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) => new Date(value).toISOString());

export type Pool = pg.Pool;
export type Queryable = Pick<pg.PoolClient, "query">;

export function createPool(connectionString: string): Pool {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Idle connections drop when Postgres restarts; without a listener Node exits.
  pool.on("error", (error) => console.error("Idle database connection failed:", error.message));
  return pool;
}

export async function transaction<T>(
  pool: Pool,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch((rollbackError: Error) => {
      broken = rollbackError;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

// Resolves from both src/ (tsx) and dist/ (bundled).
const MIGRATIONS = new URL("../migrations/", import.meta.url);

export async function migrate(pool: Pool): Promise<void> {
  const files = (await readdir(MIGRATIONS)).filter((file) => file.endsWith(".sql")).sort();
  await transaction(pool, async (client) => {
    // Only one process migrates at a time; the rest wait and find nothing to do.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('migrations'))");
    await client.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    const { rows } = await client.query<{ name: string }>("SELECT name FROM migrations");
    const applied = new Set(rows.map((row) => row.name));
    for (const file of files) {
      if (applied.has(file)) continue;
      await client.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
      await client.query("INSERT INTO migrations (name) VALUES ($1)", [file]);
      console.log(`Applied migration ${file}`);
    }
  });
}
