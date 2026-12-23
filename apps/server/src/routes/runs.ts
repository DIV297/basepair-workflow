import { Router } from "express";
import type { Pool } from "../db.ts";
import { NotFoundError, requireUuid } from "../errors.ts";
import { getRun } from "../store.ts";

export function runRoutes(pool: Pool): Router {
  const router = Router();
  router.param("id", requireUuid("Run"));

  router.get("/:id", async (req, res) => {
    const run = await getRun(pool, req.params.id);
    if (!run) throw new NotFoundError("Run");
    res.json(run);
  });

  return router;
}
