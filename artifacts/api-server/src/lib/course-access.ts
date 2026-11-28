import {
  db,
  lifetimeEntitlementsTable,
  type LearningContent,
} from "@workspace/db";
import type { CreatorCourseInput } from "@workspace/api-zod";
import { and, eq } from "drizzle-orm";
import { sanitizeLessonHtml } from "./learning-content";

export type CourseAccessLevel = "free" | "exclusive";

export function hasCourseAccess(input: {
  accessLevel: CourseAccessLevel;
  isCreator: boolean;
  hasLifetimePass?: boolean;
}): boolean {
  return (
    input.isCreator ||
    input.accessLevel === "free" ||
    input.hasLifetimePass === true
  );
}

export async function evaluateCourseAccess(input: {
  accessLevel: CourseAccessLevel;
  userId: string;
  isCreator: boolean;
}): Promise<boolean> {
  if (
    hasCourseAccess({
      accessLevel: input.accessLevel,
      isCreator: input.isCreator,
    })
  ) {
    return true;
  }

  const hasLifetimePass = await hasActiveLifetimePass(input.userId);

  return hasCourseAccess({
    accessLevel: input.accessLevel,
    isCreator: input.isCreator,
    hasLifetimePass,
  });
}

export async function hasActiveLifetimePass(userId: string): Promise<boolean> {
  const [entitlement] = await db
    .select({ id: lifetimeEntitlementsTable.id })
    .from(lifetimeEntitlementsTable)
    .where(
      and(
        eq(lifetimeEntitlementsTable.userId, userId),
        eq(lifetimeEntitlementsTable.status, "active"),
      ),
    )
    .limit(1);

  return Boolean(entitlement);
}

function metadata(course: LearningContent) {
  return {
    slug: course.slug,
    title: course.title,
    shortDescription: course.shortDescription,
    description: course.description,
    type: course.type,
    topic: course.topic,
    language: course.language,
    difficulty: course.difficulty,
    estimatedTime: course.estimatedTime,
    outcomes: course.outcomes,
    featured: course.featured,
    accent: course.accent,
    accessLevel: course.accessLevel as CourseAccessLevel,
  };
}

export function toPublicCourseSummary(
  course: LearningContent,
  hasAccess = course.accessLevel === "free",
) {
  return {
    ...metadata(course),
    hasAccess,
    isLocked: !hasAccess,
  };
}

/** partial: signed in, no Learning Pass, exclusive course with free modules (free modules complete, others locked). */
export type CourseDetailState = "public" | "locked" | "partial" | "full";

/** Exclusive courses only: free modules open to signed-in users without a pass. */
export function hasFreeModules(course: LearningContent): boolean {
  return course.accessLevel === "exclusive" &&
    (course.modules as CreatorCourseInput["modules"]).some((module) => module.isFree === true);
}

/** Preview lesson of a module: the creator's choice, else the first lesson with a video, else the first lesson. */
export function previewLessonForModule(
  _courseSlug: string,
  module: CreatorCourseInput["modules"][number],
) {
  const chosen = module.previewLessonSlug;
  return (
    module.lessons.find((lesson) => lesson.slug === chosen) ??
    module.lessons.find((lesson) => Boolean(lesson.youtubeUrl)) ??
    module.lessons[0]
  );
}

/** Free modules complete; every other module marked isLocked, its lessons reduced to syllabus fields with empty content. */
function toPartialModules(course: LearningContent) {
  const modules = course.modules as CreatorCourseInput["modules"];
  return modules.map((module) => {
    if (module.isFree) return module;
    const previewLesson = previewLessonForModule(course.slug, module);
    return {
      id: module.id,
      title: module.title,
      ...(module.description === undefined ? {} : { description: module.description }),
      ...(previewLesson ? { previewLessonSlug: previewLesson.slug } : {}),
      isLocked: true,
      lessons: module.lessons.map((lesson) => ({
        slug: lesson.slug,
        title: lesson.title,
        duration: lesson.duration,
        summary: lesson.summary,
        content: "",
      })),
    };
  });
}

function toSyllabusModules(course: LearningContent) {
  const modules = course.modules as CreatorCourseInput["modules"];

  return modules.map((module) => {
    const previewLesson = previewLessonForModule(course.slug, module);
    return {
      id: module.id,
      title: module.title,
      ...(module.description === undefined
        ? {}
        : { description: module.description }),
      ...(previewLesson ? { previewLessonSlug: previewLesson.slug } : {}),
      ...(module.isFree ? { isFree: true } : {}),
      lessons: module.lessons.map((lesson) => ({
        slug: lesson.slug,
        title: lesson.title,
        duration: lesson.duration,
        summary: lesson.summary,
      })),
    };
  });
}

export function toCourseDetail(
  course: LearningContent,
  state: CourseDetailState,
) {
  const hasAccess = state === "full";
  const safe = {
    ...metadata(course),
    hasAccess,
    isLocked: !hasAccess,
    contentState: state,
  };

  return {
    ...safe,
    modules:
      state === "full"
        ? course.modules
        : state === "partial"
          ? toPartialModules(course)
          : toSyllabusModules(course),
  };
}

export function toCoursePreview(course: LearningContent, lessonSlug?: string) {
  if (
    course.status !== "published" ||
    (course.accessLevel !== "free" && course.accessLevel !== "exclusive")
  ) return null;

  const modules = course.modules as CreatorCourseInput["modules"];
  const lessons = modules
    .map((module) => previewLessonForModule(course.slug, module))
    .filter((lesson): lesson is NonNullable<typeof lesson> => Boolean(lesson));
  const lesson = lessonSlug
    ? lessons.find((candidate) => candidate.slug === lessonSlug)
    : lessons[0];
  if (!lesson) return null;

  return {
    courseSlug: course.slug,
    lesson: {
      slug: lesson.slug,
      title: lesson.title,
      duration: lesson.duration,
      summary: lesson.summary,
      content: sanitizeLessonHtml(lesson.content),
      ...(lesson.youtubeUrl ? { youtubeUrl: lesson.youtubeUrl } : {}),
    },
  };
}

export function canStreamCourseLesson(
  course: LearningContent,
  lessonSlug: string,
  hasFullAccess: boolean,
  isSignedIn = false,
): boolean {
  if (
    course.status !== "published" ||
    (course.accessLevel !== "free" && course.accessLevel !== "exclusive")
  ) return false;

  const modules = course.modules as CreatorCourseInput["modules"];
  return modules.some(
    (module) =>
      module.lessons.some((lesson) => lesson.slug === lessonSlug) &&
      (hasFullAccess ||
        (isSignedIn && module.isFree === true && course.accessLevel === "exclusive") ||
        previewLessonForModule(course.slug, module)?.slug === lessonSlug),
  );
}