import { join } from "node:path";
import express, { type Express } from "express";
import type { Pool } from "./db.ts";
import { errorHandler, NotFoundError } from "./errors.ts";
import type { EventStream } from "./routes/events.ts";
import { pipelineRoutes } from "./routes/pipelines.ts";
import { runRoutes } from "./routes/runs.ts";

interface AppOptions {
  pool: Pool;
  events: EventStream;
  /** Built UI to serve; omitted in development, where Vite serves it. */
  webDir?: string;
}

export function createApp({ pool, events, webDir }: AppOptions): Express {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  });
  app.use("/api/pipelines", pipelineRoutes(pool));
  app.use("/api/runs", runRoutes(pool));
  app.use("/api/events", events.routes);
  app.use("/api", () => {
    throw new NotFoundError("Endpoint");
  });

  if (webDir) {
    app.use(express.static(webDir));
    // Client-side routes all load the same page.
    app.get("/{*path}", (_req, res) => res.sendFile(join(webDir, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
