import {
  ListAdminCourseAnnouncementsQueryParams, ListAdminCourseAnnouncementsResponse,
  RetryAdminCourseAnnouncementParams, RetryAdminCourseAnnouncementResponse,
} from "@workspace/api-zod";
import { db, courseAnnouncementsTable, learningContentTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { requireAuth, requirePlatformAdmin } from "../middlewares/clerkAuthMiddleware";
import { listAdminCourseAnnouncements } from "../lib/admin-course-announcements";
import { deliverCourseAnnouncements } from "../lib/course-announcements";
import { m } from "../lib/i18n";

const router: IRouter = Router();
router.use("/admin/course-announcements", requireAuth, requirePlatformAdmin);

router.get("/admin/course-announcements", async (req, res): Promise<void> => {
  const raw = req.query.page;
  const page = raw === undefined ? 1 : typeof raw === "string" && /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN;
  const parsed = ListAdminCourseAnnouncementsQueryParams.safeParse({ page });
  if (!parsed.success || !Number.isSafeInteger(page)) {
    res.status(400).json({ error: m("announcements.invalidPage") });
    return;
  }
  res.json(ListAdminCourseAnnouncementsResponse.parse(await listAdminCourseAnnouncements(page)));
});

router.post("/admin/course-announcements/:courseId/retry", async (req, res): Promise<void> => {
  const raw = req.params.courseId;
  const parsed = RetryAdminCourseAnnouncementParams.safeParse(req.params);
  if (!parsed.success || typeof raw !== "string" || !/^[1-9]\d*$/.test(raw)) {
    res.status(400).json({ error: m("announcements.invalidCourse") });
    return;
  }
  const { courseId } = parsed.data;
  const [event] = await db.select({ status: learningContentTable.status }).from(courseAnnouncementsTable)
    .innerJoin(learningContentTable, eq(courseAnnouncementsTable.courseId, learningContentTable.id))
    .where(eq(courseAnnouncementsTable.courseId, courseId));
  if (!event) {
    res.status(404).json({ error: m("announcements.notFound") });
    return;
  }
  if (event.status !== "published") {
    res.status(409).json({ error: m("announcements.courseUnpublished") });
    return;
  }
  if (process.env.NODE_ENV !== "production") {
    res.status(503).json({ error: m("announcements.emailDisabledInDev") });
    return;
  }
  const result = await deliverCourseAnnouncements({ onlyCourseIds: [courseId], onlyFailed: true, batchLimit: 20 });
  req.log.info({ actorId: req.dbUser!.id, courseId, result }, "Administrator retried course announcements");
  res.json(RetryAdminCourseAnnouncementResponse.parse(result));
});

export default router;
