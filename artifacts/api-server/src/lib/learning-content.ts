import type { CreatorCourseInput } from "@workspace/api-zod";
import { m } from "./i18n";

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

function getYouTubeVideoId(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) {
      return null;
    }

    const pathParts = url.pathname.split("/").filter(Boolean);
    const candidate =
      url.hostname.toLowerCase().endsWith("youtu.be")
        ? pathParts[0]
        : url.pathname === "/watch"
          ? url.searchParams.get("v")
          : ["embed", "shorts", "live"].includes(pathParts[0] ?? "")
            ? pathParts[1]
            : null;

    return candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)
      ? candidate
      : null;
  } catch {
    return null;
  }
}

const ALLOWED_LESSON_TAGS = new Set([
  "blockquote",
  "br",
  "code",
  "em",
  "h2",
  "h3",
  "li",
  "ol",
  "p",
  "pre",
  "strong",
  "ul",
]);

export function sanitizeLessonHtml(input: string): string {
  const content = input.replace(
    /<\s*(script|style|iframe|object|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    "",
  );
  const tagPattern = /<[^>]*>/g;
  let cursor = 0;
  let output = "";

  for (const match of content.matchAll(tagPattern)) {
    const index = match.index ?? cursor;
    output += content.slice(cursor, index).replaceAll("<", "&lt;").replaceAll(">", "&gt;");

    const token = match[0];
    const tag = token.match(
      /^<\s*(\/?)\s*([a-z0-9]+)(?:\s+[^>]*)?\s*\/?\s*>$/i,
    );
    if (tag && ALLOWED_LESSON_TAGS.has(tag[2].toLowerCase())) {
      const name = tag[2].toLowerCase();
      output += name === "br" ? "<br>" : `<${tag[1] ? "/" : ""}${name}>`;
    }

    cursor = index + token.length;
  }

  output += content.slice(cursor).replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return output;
}

export function sanitizeCreatorCourse(
  course: CreatorCourseInput,
): CreatorCourseInput {
  return {
    ...course,
    modules: course.modules.map((module) => ({
      ...module,
      lessons: module.lessons.map((lesson) => ({
        ...lesson,
        content: sanitizeLessonHtml(lesson.content),
      })),
    })),
  };
}

export function validateCreatorCourse(course: CreatorCourseInput): string[] {
  const errors: string[] = [];
  const moduleIds = new Set<string>();
  const lessonSlugs = new Set<string>();
  const questionIds = new Set<string>();

  const validateQuestion = (
    question: {
      id: string;
      options: string[];
      correctAnswer: number;
    },
    location: string,
  ) => {
    if (questionIds.has(question.id)) {
      errors.push(m("content.duplicateQuestionId", { location, id: question.id }));
    }
    questionIds.add(question.id);

    if (question.options.length < 2) {
      errors.push(m("content.needsTwoOptions", { location }));
    }
    if (
      question.correctAnswer < 0 ||
      question.correctAnswer >= question.options.length
    ) {
      errors.push(m("content.answerOutOfRange", { location }));
    }
  };

  if (course.status === "published" && course.modules.length === 0) {
    errors.push(m("content.needsModule"));
  }

  course.modules.forEach((module, moduleIndex) => {
    const moduleLabel = m("content.moduleLabel", { n: moduleIndex + 1 });
    if (moduleIds.has(module.id)) {
      errors.push(m("content.duplicateModuleId", { module: moduleLabel, id: module.id }));
    }
    moduleIds.add(module.id);

    if (
      module.previewLessonSlug !== undefined &&
      !module.lessons.some((lesson) => lesson.slug === module.previewLessonSlug)
    ) {
      errors.push(m("content.previewNotInModule", { module: moduleLabel }));
    }

    if (course.status === "published" && module.lessons.length === 0) {
      errors.push(m("content.moduleNeedsLesson", { module: moduleLabel }));
    }

    module.lessons.forEach((lesson, lessonIndex) => {
      const lessonLabel = m("content.lessonLabel", { module: moduleLabel, n: lessonIndex + 1 });
      if (lessonSlugs.has(lesson.slug)) {
        errors.push(m("content.duplicateLessonSlug", { lesson: lessonLabel, slug: lesson.slug }));
      }
      lessonSlugs.add(lesson.slug);

      if (
        lesson.youtubeUrl?.trim() &&
        !getYouTubeVideoId(lesson.youtubeUrl.trim())
      ) {
        errors.push(m("content.invalidYoutube", { lesson: lessonLabel }));
      }

      if (course.status === "published" && lesson.content.trim().length === 0) {
        errors.push(m("content.lessonNeedsContent", { lesson: lessonLabel }));
      }

      lesson.knowledgeChecks?.forEach((question, questionIndex) => {
        validateQuestion(
          question,
          m("content.knowledgeCheckLabel", { lesson: lessonLabel, n: questionIndex + 1 }),
        );
      });
    });

    if (module.quiz) {
      if (module.quiz.questions.length === 0) {
        errors.push(m("content.quizNeedsQuestion", { module: moduleLabel }));
      }
      if (
        module.quiz.passingScore !== undefined &&
        (module.quiz.passingScore < 0 || module.quiz.passingScore > 100)
      ) {
        errors.push(m("content.invalidPassingScore", { module: moduleLabel }));
      }
      module.quiz.questions.forEach((question, questionIndex) => {
        validateQuestion(
          question,
          m("content.quizQuestionLabel", { module: moduleLabel, n: questionIndex + 1 }),
        );
      });
    }
  });

  return errors;
}