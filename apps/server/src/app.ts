import express, { type Express } from "express";
import type { Pool } from "./db.ts";
import { errorHandler, NotFoundError } from "./errors.ts";
import { pipelineRoutes } from "./routes/pipelines.ts";
import { runRoutes } from "./routes/runs.ts";

export function createApp({ pool }: { pool: Pool }): Express {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  });
  app.use("/api/pipelines", pipelineRoutes(pool));
  app.use("/api/runs", runRoutes(pool));
  app.use("/api", () => {
    throw new NotFoundError("Endpoint");
  });

  app.use(errorHandler);
  return app;
}
