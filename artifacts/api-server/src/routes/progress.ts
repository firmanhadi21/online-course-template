import {
  GetLearnerProgressResponse,
  MergeLearnerProgressBody,
  MergeLearnerProgressResponse,
  type LearnerProgress,
} from "@workspace/api-zod";
import { db, learnerProgressTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";

import { emptyProgress, mergeProgress } from "../lib/progress";
import { formatValidationError } from "../lib/api-errors";
import { requireAuth } from "../middlewares/clerkAuthMiddleware";
import { m } from "../lib/i18n";

const router: IRouter = Router();

router.get("/progress", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const [record] = await db
    .select()
    .from(learnerProgressTable)
    .where(eq(learnerProgressTable.userId, req.dbUser!.id));
  const progress = record
    ? (record.progress as unknown as LearnerProgress)
    : emptyProgress();
  res.json(GetLearnerProgressResponse.parse(progress));
});

router.put("/progress", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = MergeLearnerProgressBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: formatValidationError(parsed.error, m("subject.progressData")),
    });
    return;
  }

  const userId = req.dbUser!.id;
  const progress = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const [record] = await tx
      .select()
      .from(learnerProgressTable)
      .where(eq(learnerProgressTable.userId, userId));
    const current = record
      ? (record.progress as unknown as LearnerProgress)
      : emptyProgress();
    const merged = mergeProgress(current, parsed.data);

    await tx
      .insert(learnerProgressTable)
      .values({
        userId,
        progress: merged as unknown as Record<string, unknown>,
      })
      .onConflictDoUpdate({
        target: learnerProgressTable.userId,
        set: {
          progress: merged as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
    return merged;
  });

  res.json(MergeLearnerProgressResponse.parse(progress));
});

export default router;