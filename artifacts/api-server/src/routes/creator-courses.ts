import {
  CreateCreatorCourseBody,
  CreateCreatorCourseResponse,
  GetCreatorAccessResponse,
  DeleteCreatorCourseParams,
  GetCreatorCourseParams,
  GetCreatorCourseResponse,
  ListCreatorCoursesResponse,
  UpdateCreatorCourseBody,
  UpdateCreatorCourseParams,
  UpdateCreatorCourseResponse,
} from "@workspace/api-zod";
import type { CreatorCourseInput } from "@workspace/api-zod";
import { db, learningContentTable } from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { recordCoursePublication } from "../lib/course-announcements";
import { recordedCoursePublicationDate } from "../lib/course-publication";

import {
  isContentAdmin,
  isPlatformAdmin,
  requireAuth,
  requireContentAdmin,
} from "../middlewares/clerkAuthMiddleware";
import {
  sanitizeCreatorCourse,
  validateCreatorCourse,
} from "../lib/learning-content";
import { formatValidationError } from "../lib/api-errors";
import { previewLessonForModule } from "../lib/course-access";
import { removeStoredCourseResourceFiles } from "../lib/course-resource-storage";
import { m } from "../lib/i18n";

const router: IRouter = Router();

router.get(
  "/creator/access",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    res.json(GetCreatorAccessResponse.parse({
      isCreator: await isContentAdmin(req),
      isAdmin: await isPlatformAdmin(req),
    }));
  },
);

router.use("/creator/courses", requireAuth, requireContentAdmin);

function toCreatorCourse(course: typeof learningContentTable.$inferSelect) {
  const { id, createdAt, publishedAt, ...content } = course;
  const modules = content.modules as CreatorCourseInput["modules"];
  return {
    ...content,
    modules: modules.map((module) => {
      const preview = previewLessonForModule(course.slug, module);
      return {
        ...module,
        ...(preview ? { previewLessonSlug: preview.slug } : {}),
      };
    }),
    updatedAt: course.updatedAt.toISOString(),
  };
}

function toCourseValues(data: {
  slug: string;
  title: string;
  shortDescription: string;
  description: string;
  type: string;
  topic: string;
  language: string;
  difficulty: string;
  estimatedTime: string;
  outcomes: string[];
  featured: boolean;
  accent: string;
  accessLevel: "free" | "exclusive";
  modules: unknown[];
  status: "draft" | "published";
  sortOrder: number;
}) {
  return {
    slug: data.slug,
    title: data.title,
    shortDescription: data.shortDescription,
    description: data.description,
    type: data.type,
    topic: data.topic,
    language: data.language,
    difficulty: data.difficulty,
    estimatedTime: data.estimatedTime,
    outcomes: data.outcomes,
    featured: data.featured,
    accent: data.accent,
    accessLevel: data.accessLevel,
    modules: data.modules,
    status: data.status,
    sortOrder: data.sortOrder,
    updatedAt: new Date(),
  };
}

router.get(
  "/creator/courses",
  async (_req: Request, res: Response): Promise<void> => {
    const courses = await db
      .select()
      .from(learningContentTable)
      .orderBy(
        asc(learningContentTable.sortOrder),
        asc(learningContentTable.title),
      );

    res.json(
      ListCreatorCoursesResponse.parse(
        courses.map((course) => {
          const content = toCreatorCourse(course);
          return {
            slug: content.slug,
            title: content.title,
            shortDescription: content.shortDescription,
            type: content.type,
            topic: content.topic,
            language: content.language,
            difficulty: content.difficulty,
            featured: content.featured,
            accessLevel: content.accessLevel,
            status: content.status,
            sortOrder: content.sortOrder,
            updatedAt: content.updatedAt,
          };
        }),
      ),
    );
  },
);

router.post(
  "/creator/courses",
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreateCreatorCourseBody.safeParse(req.body);
    if (!parsed.success) {
      req.log.warn({ errors: parsed.error.message }, "Invalid course input");
      res.status(400).json({
        error: formatValidationError(parsed.error, m("subject.courseData")),
      });
      return;
    }
    const courseInput = sanitizeCreatorCourse(parsed.data);
    const validationErrors = validateCreatorCourse(courseInput);
    if (validationErrors.length > 0) {
      res.status(400).json({ error: validationErrors.join(". ") });
      return;
    }

    const [existing] = await db
      .select({ slug: learningContentTable.slug })
      .from(learningContentTable)
      .where(eq(learningContentTable.slug, courseInput.slug))
      .limit(1);
    if (existing) {
      res.status(409).json({
        error: m("course.slugTaken"),
      });
      return;
    }

    const course = await db.transaction(async (tx) => {
      const [created] = await tx.insert(learningContentTable)
        .values({
          ...toCourseValues(courseInput),
          publishedAt: courseInput.status === "published" ? new Date() : null,
        }).returning();
      if (created.status === "published") await recordCoursePublication(tx, created, true);
      return created;
    });

    res.status(201).json(
      CreateCreatorCourseResponse.parse(toCreatorCourse(course)),
    );
  },
);

router.get(
  "/creator/courses/:slug",
  async (req: Request, res: Response): Promise<void> => {
    const params = GetCreatorCourseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.courseParams")),
      });
      return;
    }

    const [course] = await db
      .select()
      .from(learningContentTable)
      .where(eq(learningContentTable.slug, params.data.slug))
      .limit(1);
    if (!course) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }

    res.json(GetCreatorCourseResponse.parse(toCreatorCourse(course)));
  },
);

router.put(
  "/creator/courses/:slug",
  async (req: Request, res: Response): Promise<void> => {
    const params = UpdateCreatorCourseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.courseParams")),
      });
      return;
    }
    const parsed = UpdateCreatorCourseBody.safeParse(req.body);
    if (!parsed.success) {
      req.log.warn({ errors: parsed.error.message }, "Invalid course input");
      res.status(400).json({
        error: formatValidationError(parsed.error, m("subject.courseData")),
      });
      return;
    }
    const courseInput = sanitizeCreatorCourse(parsed.data);
    const validationErrors = validateCreatorCourse(courseInput);
    if (validationErrors.length > 0) {
      res.status(400).json({ error: validationErrors.join(". ") });
      return;
    }

    if (courseInput.slug !== params.data.slug) {
      const [slugOwner] = await db
        .select({ slug: learningContentTable.slug })
        .from(learningContentTable)
        .where(eq(learningContentTable.slug, courseInput.slug))
        .limit(1);
      if (slugOwner) {
        res.status(409).json({
          error: m("course.slugTaken"),
        });
        return;
      }
    }

    const course = await db.transaction(async (tx) => {
      const [snapshot] = await tx.select({
        course: learningContentTable,
        publishedAt: recordedCoursePublicationDate,
      }).from(learningContentTable)
        .where(eq(learningContentTable.slug, params.data.slug)).for("update");
      const previous = snapshot?.course;
      if (!previous) return undefined;
      // Establish a non-sending baseline for courses published before this feature.
      if (previous.status === "published") await recordCoursePublication(tx, previous, false);
      const [updated] = await tx.update(learningContentTable)
        .set({
          ...toCourseValues(courseInput),
          publishedAt: snapshot.publishedAt ?? (
            previous.status === "published" ? previous.createdAt
              : courseInput.status === "published" ? new Date() : null
          ),
        }).where(eq(learningContentTable.id, previous.id)).returning();
      if (previous.status !== "published" && updated.status === "published") {
        await recordCoursePublication(tx, updated, true);
      }
      return updated;
    });
    if (!course) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }

    res.json(UpdateCreatorCourseResponse.parse(toCreatorCourse(course)));
  },
);

router.delete(
  "/creator/courses/:slug",
  async (req: Request, res: Response): Promise<void> => {
    const params = DeleteCreatorCourseParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.courseParams")),
      });
      return;
    }

    try {
      await removeStoredCourseResourceFiles(params.data.slug);
    } catch (error) {
      req.log.error({ err: error }, "Failed to remove course files before deleting course");
      res.status(503).json({ error: m("course.filesNotDeleted") });
      return;
    }

    const [deleted] = await db
      .delete(learningContentTable)
      .where(eq(learningContentTable.slug, params.data.slug))
      .returning({ slug: learningContentTable.slug });
    if (!deleted) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }

    res.status(204).end();
  },
);

export default router;