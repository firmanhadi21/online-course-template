import {
  CreateCreatorCourseBody,
  GetCourseResponse,
  type CreatorCourseInput,
} from "@workspace/api-zod";
import type { LearningContent } from "@workspace/db";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  sanitizeCreatorCourse,
  validateCreatorCourse,
} from "./learning-content";
import { hasVerifiedAllowedEmail } from "./content-admin";
import { m } from "./i18n";
import {
  canStreamCourseLesson,
  hasCourseAccess,
  hasFreeModules,
  toCoursePreview,
  toCourseDetail,
  toPublicCourseSummary,
} from "./course-access";

const validCourse: CreatorCourseInput = {
  slug: "safe-course",
  title: "Safe course",
  shortDescription: "A valid course",
  description: "A valid course",
  type: "course",
  topic: "spatial",
  language: "en",
  difficulty: "beginner",
  estimatedTime: "30 min",
  outcomes: ["Learn safely"],
  featured: false,
  accent: "bg-sky-500",
  accessLevel: "free",
  status: "published",
  sortOrder: 0,
  modules: [
    {
      id: "module-one",
      title: "Module one",
      description: "Module description",
      lessons: [
        {
          slug: "lesson-one",
          title: "Lesson one",
          duration: "10 min",
          summary: "A lesson",
          youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          content: "<p>Safe <strong>content</strong>.</p>",
          knowledgeChecks: [
            {
              id: "check-one",
              question: "Which answer?",
              options: ["Wrong", "Right"],
              correctAnswer: 1,
              explanation: "Right is right.",
            },
          ],
        },
      ],
      quiz: {
        title: "Assessment",
        description: "A final check",
        passingScore: 70,
        questions: [
          {
            id: "quiz-one",
            question: "Which answer?",
            options: ["Right", "Wrong"],
            correctAnswer: 0,
            explanation: "Right is right.",
          },
        ],
      },
    },
  ],
};

describe("creator course integrity", () => {
  it("accepts a selected preview only when the lesson belongs to that module", () => {
    const module = validCourse.modules[0];
    const secondLesson = { ...module.lessons[0], slug: "another-lesson", knowledgeChecks: [] };
    const selected: CreatorCourseInput = {
      ...validCourse,
      modules: [{ ...module, lessons: [...module.lessons, secondLesson], previewLessonSlug: "another-lesson" }],
    };
    assert.equal(CreateCreatorCourseBody.safeParse(selected).success, true);
    assert.deepEqual(validateCreatorCourse(selected), []);
    const previewError = m("content.previewNotInModule", { module: m("content.moduleLabel", { n: 1 }) });
    assert.ok(
      validateCreatorCourse({
        ...selected,
        modules: [{ ...selected.modules[0], previewLessonSlug: "missing-lesson" }],
      }).includes(previewError),
    );
    assert.ok(
      validateCreatorCourse({
        ...selected,
        modules: [{ ...module, previewLessonSlug: "another-lesson" }],
      }).includes(previewError),
    );
    assert.ok(
      validateCreatorCourse({
        ...selected,
        accessLevel: "exclusive",
        modules: [{ ...module, previewLessonSlug: "another-lesson" }],
      }).includes(previewError),
    );
  });

  it("accepts only supported access levels", () => {
    assert.equal(CreateCreatorCourseBody.safeParse(validCourse).success, true);
    assert.equal(
      CreateCreatorCourseBody.safeParse({
        ...validCourse,
        accessLevel: "subscriber-only",
      }).success,
      false,
    );
  });

  it("preserves nested assessments while removing executable lesson markup", () => {
    const input: CreatorCourseInput = {
      ...validCourse,
      modules: [
        {
          ...validCourse.modules[0],
          lessons: [
            {
              ...validCourse.modules[0].lessons[0],
              content:
                '<script>alert(1)</script><p onclick="alert(2)">Safe text</p><img src=x onerror="alert(3)">',
            },
          ],
        },
      ],
    };

    const sanitized = sanitizeCreatorCourse(input);

    assert.equal(
      sanitized.modules[0].lessons[0].content,
      "<p>Safe text</p>",
    );
    assert.deepEqual(sanitized.modules[0].quiz, validCourse.modules[0].quiz);
    assert.deepEqual(
      sanitized.modules[0].lessons[0].knowledgeChecks,
      validCourse.modules[0].lessons[0].knowledgeChecks,
    );
  });

  it("rejects duplicate routing keys and invalid answer indexes", () => {
    const invalid: CreatorCourseInput = {
      ...validCourse,
      modules: [
        validCourse.modules[0],
        {
          ...validCourse.modules[0],
          lessons: [
            {
              ...validCourse.modules[0].lessons[0],
              knowledgeChecks: [
                {
                  id: "bad-check",
                  question: "Broken question",
                  options: ["Only option"],
                  correctAnswer: 3,
                  explanation: "Broken",
                },
              ],
            },
          ],
          quiz: undefined,
        },
      ],
    };

    const errors = validateCreatorCourse(invalid);
    const secondModule = m("content.moduleLabel", { n: 2 });
    const lesson = m("content.lessonLabel", { module: secondModule, n: 1 });
    const check = m("content.knowledgeCheckLabel", { lesson, n: 1 });
    const expected = [
      m("content.duplicateModuleId", { module: secondModule, id: validCourse.modules[0].id }),
      m("content.duplicateLessonSlug", { lesson, slug: validCourse.modules[0].lessons[0].slug }),
      m("content.needsTwoOptions", { location: check }),
      m("content.answerOutOfRange", { location: check }),
    ];
    for (const message of expected) assert.ok(errors.includes(message), `${message} not in ${errors.join(" | ")}`);
  });

  it("rejects a published lesson emptied by content sanitization", () => {
    const sanitized = sanitizeCreatorCourse({
      ...validCourse,
      modules: [
        {
          ...validCourse.modules[0],
          lessons: [
            {
              ...validCourse.modules[0].lessons[0],
              content: "<script>alert(1)</script>",
            },
          ],
        },
      ],
    });

    const firstLesson = m("content.lessonLabel", { module: m("content.moduleLabel", { n: 1 }), n: 1 });
    assert.ok(
      validateCreatorCourse(sanitized).includes(m("content.lessonNeedsContent", { lesson: firstLesson })),
    );
  });

  it("accepts supported YouTube links and rejects arbitrary video URLs", () => {
    const withYouTubeUrl = (youtubeUrl: string): CreatorCourseInput => ({
      ...validCourse,
      modules: [
        {
          ...validCourse.modules[0],
          lessons: [
            {
              ...validCourse.modules[0].lessons[0],
              youtubeUrl,
            },
          ],
        },
      ],
    });

    assert.deepEqual(
      validateCreatorCourse(
        withYouTubeUrl("https://youtu.be/dQw4w9WgXcQ"),
      ),
      [],
    );
    const lesson = m("content.lessonLabel", { module: m("content.moduleLabel", { n: 1 }), n: 1 });
    assert.deepEqual(
      validateCreatorCourse(
        withYouTubeUrl("https://example.com/dQw4w9WgXcQ"),
      ),
      [m("content.invalidYoutube", { lesson })],
    );
  });
});

describe("course access", () => {
  it("allows free courses without a pass, active entitlements, and creators", () => {
    assert.equal(
      hasCourseAccess({
        accessLevel: "free",
        isCreator: false,
        hasLifetimePass: false,
      }),
      true,
    );
    assert.equal(
      hasCourseAccess({
        accessLevel: "exclusive",
        isCreator: false,
        hasLifetimePass: true,
      }),
      true,
    );
    assert.equal(
      hasCourseAccess({
        accessLevel: "exclusive",
        isCreator: true,
        hasLifetimePass: false,
      }),
      true,
    );
  });

  it("denies exclusive content without an active global lifetime pass", () => {
    assert.equal(
      hasCourseAccess({
        accessLevel: "exclusive",
        isCreator: false,
      }),
      false,
    );
    assert.equal(
      hasCourseAccess({
        accessLevel: "exclusive",
        isCreator: false,
        hasLifetimePass: false,
      }),
      false,
    );
  });

  it("uses one global lifetime pass decision for every exclusive course", () => {
    const accessContext = {
      isCreator: false,
      hasLifetimePass: true,
    };

    assert.equal(
      hasCourseAccess({ accessLevel: "exclusive", ...accessContext }),
      true,
    );
    assert.equal(
      hasCourseAccess({ accessLevel: "exclusive", ...accessContext }),
      true,
    );
  });

  it("returns the syllabus fields and recursively excludes protected fields from public and locked projections", () => {
    const course: LearningContent = {
      ...validCourse,
      id: 1,
      accessLevel: "exclusive",
      createdAt: new Date(),
      publishedAt: null,
      updatedAt: new Date(),
    };

    for (const state of ["public", "locked"] as const) {
      const projection = toCourseDetail(course, state);
      assert.equal(projection.contentState, state);
      assert.equal(projection.hasAccess, false);
      assert.equal(projection.isLocked, true);
      assert.deepEqual(projection.modules, [
        {
          id: "module-one",
          title: "Module one",
          description: "Module description",
          previewLessonSlug: "lesson-one",
          lessons: [
            {
              slug: "lesson-one",
              title: "Lesson one",
              duration: "10 min",
              summary: "A lesson",
            },
          ],
        },
      ]);

      const serialized = JSON.stringify(projection);
      for (const protectedField of [
        "content",
        "youtubeUrl",
        "knowledgeChecks",
        "quiz",
        "questions",
        "options",
        "correctAnswer",
        "explanation",
        "passingScore",
        "progress",
      ]) {
        assert.equal(
          serialized.includes(`"${protectedField}"`),
          false,
          `${protectedField} must not appear in a ${state} projection`,
        );
      }
    }

    const freeCourse: LearningContent = {
      ...course,
      accessLevel: "free",
    };
    const anonymousFreeProjection = toCourseDetail(freeCourse, "public");
    assert.equal(anonymousFreeProjection.hasAccess, false);
    assert.equal(anonymousFreeProjection.isLocked, true);
  });

  it("keeps complete lesson and assessment data in an authorized full projection", () => {
    const course: LearningContent = {
      ...validCourse,
      id: 1,
      createdAt: new Date(),
      publishedAt: null,
      updatedAt: new Date(),
    };

    const projection = toCourseDetail(course, "full");
    assert.equal(projection.contentState, "full");
    assert.equal(projection.hasAccess, true);
    assert.equal(projection.isLocked, false);
    assert.deepEqual(projection.modules, validCourse.modules);
  });

  it("returns only the sanitized first lesson for a free-course preview", () => {
    const course: LearningContent = {
      ...validCourse,
      id: 1,
      accessLevel: "free",
      modules: [
        {
          ...validCourse.modules[0],
          lessons: [
            {
              ...validCourse.modules[0].lessons[0],
              content:
                '<p>Preview content</p><script>alert("unsafe")</script>',
            },
            {
              ...validCourse.modules[0].lessons[0],
              slug: "second-lesson",
            },
          ],
        },
      ],
      createdAt: new Date(),
      publishedAt: null,
      updatedAt: new Date(),
    };

    const preview = toCoursePreview(course);
    assert.ok(preview);
    assert.deepEqual(preview.lesson, {
      slug: "lesson-one",
      title: "Lesson one",
      duration: "10 min",
      summary: "A lesson",
      content: "<p>Preview content</p>",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });
    const serialized = JSON.stringify(preview);
    for (const protectedField of [
      "knowledgeChecks",
      "quiz",
      "questions",
      "correctAnswer",
      "explanation",
      "passingScore",
      "progress",
      "second-lesson",
    ]) {
      assert.equal(serialized.includes(protectedField), false);
    }
  });

  it("returns only the selected lesson of an exclusive course", () => {
    const course: LearningContent = {
      ...validCourse,
      id: 1,
      accessLevel: "exclusive",
      createdAt: new Date(),
      publishedAt: null,
      updatedAt: new Date(),
    };

    assert.equal(toCoursePreview(course)?.lesson.slug, "lesson-one");
    assert.equal(toCoursePreview(course, "not-selected"), null);
    assert.equal(toCoursePreview({ ...course, status: "draft" }), null);
  });

  it("opens free modules to signed-in users only, and keeps other modules locked", () => {
    const lesson = (slug: string) => ({ ...validCourse.modules[0].lessons[0], slug, title: slug });
    const course: LearningContent = {
      ...validCourse,
      id: 1,
      accessLevel: "exclusive",
      modules: [
        { id: "free", title: "Free", isFree: true, previewLessonSlug: "f1", lessons: [lesson("f1"), lesson("f2")] },
        { id: "paid", title: "Paid", previewLessonSlug: "p1", lessons: [lesson("p1"), lesson("p2")] },
      ],
      createdAt: new Date(),
      publishedAt: null,
      updatedAt: new Date(),
    };

    // anonymous: only the one preview lesson per module, free module included
    assert.equal(hasFreeModules(course), true);
    assert.equal(hasFreeModules({ ...course, accessLevel: "free" }), false);
    assert.equal(toCoursePreview(course, "f1")?.lesson.slug, "f1");
    assert.equal(toCoursePreview(course, "f2"), null);
    assert.equal(toCoursePreview(course, "p2"), null);
    assert.equal(canStreamCourseLesson(course, "f2", false), false);
    assert.equal(canStreamCourseLesson(course, "f2", false, true), true);
    assert.equal(canStreamCourseLesson(course, "p2", false, true), false);
    assert.equal(canStreamCourseLesson(course, "p2", true), true);

    const syllabus = toCourseDetail(course, "public");
    const modules = syllabus.modules as Array<{ isFree?: boolean }>;
    assert.deepEqual(modules.map((module) => module.isFree), [true, undefined]);
    assert.equal(JSON.stringify(syllabus).includes("<p>"), false);

    // signed in without a pass: free module complete, the other locked without content or quiz
    const partial = toCourseDetail(course, "partial");
    assert.equal(partial.contentState, "partial");
    assert.equal(partial.hasAccess, false);
    const [free, paid] = partial.modules as Array<{
      isLocked?: boolean; quiz?: unknown; lessons: Array<{ content: string; youtubeUrl?: string; knowledgeChecks?: unknown }>;
    }>;
    assert.equal(free.isLocked, undefined);
    assert.equal(free.lessons[1].content.includes("<p>"), true);
    assert.equal(paid.isLocked, true);
    assert.equal(paid.quiz, undefined);
    assert.deepEqual(paid.lessons.map((lesson) => lesson.content), ["", ""]);
    assert.equal(paid.lessons.some((lesson) => lesson.youtubeUrl || lesson.knowledgeChecks), false);
    assert.doesNotThrow(() => GetCourseResponse.parse(partial));
  });

  it("personalizes catalogue access without exposing protected modules", () => {
    const course: LearningContent = {
      ...validCourse,
      id: 1,
      accessLevel: "exclusive",
      createdAt: new Date(),
      publishedAt: null,
      updatedAt: new Date(),
    };

    const summary = toPublicCourseSummary(course, true);
    assert.equal(summary.hasAccess, true);
    assert.equal(summary.isLocked, false);
    assert.equal("modules" in summary, false);
    assert.equal(JSON.stringify(summary).includes("correctAnswer"), false);
  });
});

describe("creator email authorization", () => {
  const allowlist = new Set(["creator@example.com"]);

  it("accepts a matching verified Clerk email", () => {
    assert.equal(
      hasVerifiedAllowedEmail(
        [
          {
            emailAddress: "Creator@Example.com",
            verification: { status: "verified" },
          },
        ],
        allowlist,
      ),
      true,
    );
  });

  it("rejects a matching unverified Clerk email", () => {
    assert.equal(
      hasVerifiedAllowedEmail(
        [
          {
            emailAddress: "creator@example.com",
            verification: { status: "unverified" },
          },
        ],
        allowlist,
      ),
      false,
    );
  });
});