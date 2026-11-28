import {
  GetCourseParams,
  GetCourseLessonPreviewParams,
  GetCourseLessonPreviewResponse,
  GetCoursePreviewParams,
  GetCoursePreviewResponse,
  GetCourseResponse,
  ListCoursesResponse,
  ListCoursesQueryParams,
} from "@workspace/api-zod";
import { db, learningContentTable } from "@workspace/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";

import {
  evaluateCourseAccess,
  hasActiveLifetimePass,
  hasCourseAccess,
  hasFreeModules,
  toCourseDetail,
  toCoursePreview,
  toPublicCourseSummary,
  type CourseAccessLevel,
} from "../lib/course-access";
import {
  isContentAdmin,
  resolveAuthenticatedUser,
} from "../middlewares/clerkAuthMiddleware";
import { formatValidationError } from "../lib/api-errors";
import { recordedCoursePublicationDate } from "../lib/course-publication";
import { m } from "../lib/i18n";

const router: IRouter = Router();

async function sendCoursePreview(
  req: Request,
  res: Response,
  courseSlug: string,
  lessonSlug?: string,
): Promise<void> {
    const [course] = await db
      .select()
      .from(learningContentTable)
      .where(
        and(
          eq(learningContentTable.slug, courseSlug),
          eq(learningContentTable.status, "published"),
        ),
      );

    if (!course) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }
    const preview = toCoursePreview(course, lessonSlug);
    if (!preview) {
      res.status(404).json({ error: m("course.previewUnavailable") });
      return;
    }

    res.set("Cache-Control", "private, no-store");
    res.vary("Authorization");
    res.vary("Cookie");
    res.json(
      lessonSlug
        ? GetCourseLessonPreviewResponse.parse(preview)
        : GetCoursePreviewResponse.parse(preview),
    );
}

router.get(
  "/courses/:slug/preview",
  async (req: Request, res: Response): Promise<void> => {
    const params = GetCoursePreviewParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.courseParams")),
      });
      return;
    }
    await sendCoursePreview(req, res, params.data.slug);
  },
);

router.get(
  "/courses/:slug/lessons/:lessonSlug/preview",
  async (req: Request, res: Response): Promise<void> => {
    const params = GetCourseLessonPreviewParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.lessonParams")),
      });
      return;
    }
    await sendCoursePreview(req, res, params.data.slug, params.data.lessonSlug);
  },
);

router.get("/courses", async (req: Request, res: Response): Promise<void> => {
  const query = ListCoursesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: formatValidationError(query.error, m("subject.catalogOrder")) });
    return;
  }
  const dbUser = await resolveAuthenticatedUser(req);
  const isCreator = dbUser ? await isContentAdmin(req) : false;
  const hasLifetimePass = dbUser
    ? await hasActiveLifetimePass(dbUser.id)
    : false;
  const courses = await db
    .select()
    .from(learningContentTable)
    .where(eq(learningContentTable.status, "published"))
    .orderBy(...(query.data.sort === "published"
      ? [
          desc(sql`coalesce(${recordedCoursePublicationDate}, ${learningContentTable.createdAt})`),
          desc(learningContentTable.id),
        ]
      : [asc(learningContentTable.sortOrder), asc(learningContentTable.title)]));

  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  res.vary("Cookie");
  res.json(
    ListCoursesResponse.parse(
      courses.map((course) =>
        toPublicCourseSummary(
          course,
          dbUser
            ? hasCourseAccess({
                accessLevel: course.accessLevel as CourseAccessLevel,
                isCreator,
                hasLifetimePass,
              })
            : false,
        ),
      ),
    ),
  );
});

router.get("/courses/:slug", async (req: Request, res: Response): Promise<void> => {
  const params = GetCourseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({
      error: formatValidationError(params.error, m("subject.courseParams")),
    });
    return;
  }

  const [course] = await db
    .select()
    .from(learningContentTable)
    .where(
      and(
        eq(learningContentTable.slug, params.data.slug),
        eq(learningContentTable.status, "published"),
      ),
    );

  if (!course) {
    res.status(404).json({ error: m("course.notFound") });
    return;
  }

  const dbUser = await resolveAuthenticatedUser(req);
  let contentState: "public" | "locked" | "partial" | "full" = "public";

  if (dbUser) {
    const isCreator = await isContentAdmin(req);
    const hasAccess = await evaluateCourseAccess({
      accessLevel: course.accessLevel as CourseAccessLevel,
      userId: dbUser.id,
      isCreator,
    });
    contentState = hasAccess ? "full" : hasFreeModules(course) ? "partial" : "locked";
  }

  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  res.vary("Cookie");
  res.json(GetCourseResponse.parse(toCourseDetail(course, contentState)));
});

export default router;