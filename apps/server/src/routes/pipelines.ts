import { createPipelineSchema } from "@pipeline/shared";
import { Router } from "express";
import type { Pool } from "../db.ts";
import { NotFoundError, requireUuid } from "../errors.ts";
import { createPipeline, getPipeline, listPipelines, queueRun } from "../store.ts";

export function pipelineRoutes(pool: Pool): Router {
  const router = Router();
  router.param("id", requireUuid("Pipeline"));

  router.get("/", async (_req, res) => {
    res.json(await listPipelines(pool));
  });

  router.post("/", async (req, res) => {
    const input = createPipelineSchema.parse(req.body);
    res.status(201).json(await createPipeline(pool, input));
  });

  router.get("/:id", async (req, res) => {
    const pipeline = await getPipeline(pool, req.params.id);
    if (!pipeline) throw new NotFoundError("Pipeline");
    res.json(pipeline);
  });

  router.post("/:id/runs", async (req, res) => {
    const run = await queueRun(pool, req.params.id);
    if (!run) throw new NotFoundError("Pipeline");
    res.status(201).json(run);
  });

  return router;
}
