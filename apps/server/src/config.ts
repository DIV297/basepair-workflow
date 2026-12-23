function integer(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/pipelines",
  port: integer("PORT", 3000),
  webDir: process.env.WEB_DIR,
  /** When set, a new database gets example pipelines, one of which calls this URL. */
  exampleHealthUrl: process.env.EXAMPLE_HEALTH_URL,
  concurrency: integer("WORKER_CONCURRENCY", 8),
  leaseMs: integer("LEASE_MS", 15_000),
};
