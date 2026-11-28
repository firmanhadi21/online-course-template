import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";

import { db, learningContentTable, usersTable, courseAnnouncementsTable, courseAnnouncementDeliveriesTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

import app from "../app";
import { recordedCoursePublicationDate } from "../lib/course-publication";
import {
  canStreamCourseLesson,
  toCoursePreview,
} from "../lib/course-access";

const testRunId = crypto.randomUUID().slice(0, 8);
const freeCourseSlug = `free-preview-${testRunId}`;
const exclusiveCourseSlug = `exclusive-preview-${testRunId}`;
const draftCourseSlug = `draft-preview-${testRunId}`;

test("publication sorting is newest first, ignores edits, falls back for legacy courses, and leaves default order unchanged", async () => {
  const slugs = ["newest", "older", "legacy", "same-date", "draft", "recorded"].map((label) => `sort-${label}-${testRunId}`);
  const recipientId = `sort-recipient-${testRunId}`;
  const common = {
    shortDescription: "Publication sort test", description: "Test",
    type: "course", topic: "Testing", language: "id", difficulty: "beginner",
    estimatedTime: "1 jam", outcomes: [], modules: [], featured: true,
    accent: "blue", status: "published",
  };
  try {
    const inserted = await db.insert(learningContentTable).values([
      { ...common, slug: slugs[0], title: "Z newest", sortOrder: 30,
        publishedAt: new Date("2026-03-01Z"), createdAt: new Date("2026-01-01Z") },
      { ...common, slug: slugs[1], title: "A older", sortOrder: 10,
        publishedAt: new Date("2026-01-01Z"), createdAt: new Date("2026-04-01Z"), updatedAt: new Date("2026-10-01Z") },
      { ...common, slug: slugs[2], title: "B legacy", sortOrder: 20,
        publishedAt: null, createdAt: new Date("2026-02-01Z") },
      { ...common, slug: slugs[3], title: "C same date", sortOrder: 40,
        publishedAt: new Date("2026-03-01Z"), createdAt: new Date("2026-02-01Z") },
      { ...common, slug: slugs[4], title: "Draft", status: "draft",
        publishedAt: new Date("2026-12-01Z") },
      { ...common, slug: slugs[5], title: "D recorded", sortOrder: 50,
        publishedAt: null, createdAt: new Date("2025-01-01Z") },
    ]).returning();
    await db.insert(usersTable).values({ id: recipientId });
    for (const index of [2, 5]) {
      const course = inserted[index]!;
      await db.insert(courseAnnouncementsTable).values({
        courseId: course.id, slug: course.slug, title: course.title,
        shortDescription: course.shortDescription, accessLevel: course.accessLevel,
        publishedAt: new Date("2026-04-01Z"),
      });
    }
    // Only the recorded course had an actual announcement. The other event
    // is a non-sending legacy baseline, not a newly published course.
    await db.insert(courseAnnouncementDeliveriesTable).values({
      courseId: inserted[5]!.id, userId: recipientId,
    });
    await db.transaction(async (tx) => {
      const [snapshot] = await tx.select({
        course: learningContentTable,
        publishedAt: recordedCoursePublicationDate,
      }).from(learningContentTable)
        .where(eq(learningContentTable.id, inserted[5]!.id)).for("update");
      assert.ok(snapshot.publishedAt instanceof Date);
      assert.equal(snapshot.publishedAt.toISOString(), "2026-04-01T00:00:00.000Z");
      await tx.update(learningContentTable).set({ publishedAt: snapshot.publishedAt })
        .where(eq(learningContentTable.id, snapshot.course.id));
    });
    await withServer(async (base) => {
      async function list(suffix: string) {
        const response = await fetch(`${base}/api/courses${suffix}`);
        assert.equal(response.status, 200);
        const rows = await response.json() as { slug: string }[];
        return rows.map((course) => course.slug).filter((slug) => slugs.includes(slug));
      }
      assert.deepEqual(await list("?sort=published"), [slugs[5], slugs[3], slugs[0], slugs[2], slugs[1]]);
      assert.deepEqual(await list(""), [slugs[1], slugs[2], slugs[0], slugs[3], slugs[5]]);
      await db.update(learningContentTable).set({ title: "Edited older course", updatedAt: new Date() })
        .where(eq(learningContentTable.slug, slugs[1]));
      assert.deepEqual(await list("?sort=published"), [slugs[5], slugs[3], slugs[0], slugs[2], slugs[1]]);
      assert.equal((await fetch(`${base}/api/courses?sort=invalid`)).status, 400);
    });
  } finally {
    await db.delete(learningContentTable).where(inArray(learningContentTable.slug, slugs));
    await db.delete(usersTable).where(eq(usersTable.id, recipientId));
  }
});

async function withServer<T>(run: (baseUrl: string) => Promise<T>): Promise<T> {
  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("public previews expose the requested lesson of a published free course without assessments", async () => {
  const lessons = [
    {
      slug: "intro",
      title: "Introductory lesson",
      duration: "5 min",
      summary: "A short introduction",
      content: '<p>Preview body</p><script>alert("unsafe")</script>',
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      knowledgeChecks: [
        {
          id: "check-one",
          question: "Which answer is correct?",
          options: ["No", "Yes"],
          correctAnswer: 1,
          explanation: "The second answer is correct.",
        },
      ],
    },
    {
      slug: "later-lesson",
      title: "Later lesson",
      duration: "10 min",
      summary: "The next module",
      content: '<p>Later lesson body</p><script>alert("unsafe")</script>',
      youtubeUrl: "https://youtu.be/aqz-KE-bpKQ",
      knowledgeChecks: [
        {
          id: "check-two",
          question: "Is this an assessment?",
          options: ["No", "Yes"],
          correctAnswer: 1,
          explanation: "An answer must not appear in the preview.",
        },
      ],
    },
    {
      slug: "unselected-lesson",
      title: "Not chosen for preview",
      duration: "8 min",
      summary: "Full course material",
      content: "<p>Unselected lesson body</p>",
    },
  ];
  const modules = [
    {
      id: "module-one",
      title: "Module one",
      lessons: [lessons[0], lessons[2]],
      quiz: {
        title: "Module assessment",
        description: "Assessment description",
        passingScore: 70,
        questions: [
          {
            id: "quiz-one",
            question: "Quiz question",
            options: ["A", "B"],
            correctAnswer: 0,
            explanation: "Quiz answer",
          },
        ],
      },
    },
    {
      id: "module-two",
      title: "Module two",
      lessons: [lessons[1]],
    },
  ];

  await db.insert(learningContentTable).values([
    {
      slug: freeCourseSlug,
      title: "Free course preview test",
      shortDescription: "Preview test",
      description: "Test course",
      type: "course",
      topic: "Testing",
      language: "English",
      difficulty: "beginner",
      estimatedTime: "15 min",
      outcomes: [],
      featured: false,
      accent: "blue",
      accessLevel: "free",
      status: "published",
      modules,
      sortOrder: 0,
    },
    {
      slug: exclusiveCourseSlug,
      title: "Exclusive course preview test",
      shortDescription: "Locked test",
      description: "Exclusive test course",
      type: "course",
      topic: "Testing",
      language: "English",
      difficulty: "beginner",
      estimatedTime: "15 min",
      outcomes: [],
      featured: false,
      accent: "blue",
      accessLevel: "exclusive",
      status: "published",
      modules: [
        { ...modules[0], previewLessonSlug: "unselected-lesson" },
        { ...modules[1], previewLessonSlug: "later-lesson" },
      ],
      sortOrder: 0,
    },
    {
      slug: draftCourseSlug,
      title: "Draft course preview test",
      shortDescription: "Draft test",
      description: "Draft test course",
      type: "course",
      topic: "Testing",
      language: "English",
      difficulty: "beginner",
      estimatedTime: "15 min",
      outcomes: [],
      featured: false,
      accent: "blue",
      accessLevel: "free",
      status: "draft",
      modules,
      sortOrder: 0,
    },
  ]);

  try {
    const storedCourses = await db
      .select()
      .from(learningContentTable)
      .where(inArray(learningContentTable.slug, [
        freeCourseSlug,
        exclusiveCourseSlug,
        draftCourseSlug,
      ]));
    const freeCourse = storedCourses.find((course) => course.slug === freeCourseSlug);
    const exclusiveCourse = storedCourses.find((course) => course.slug === exclusiveCourseSlug);
    const draftCourse = storedCourses.find((course) => course.slug === draftCourseSlug);
    assert.ok(freeCourse && exclusiveCourse && draftCourse);
    assert.equal(canStreamCourseLesson(freeCourse, "intro", false), true);
    assert.equal(canStreamCourseLesson(freeCourse, "later-lesson", false), true);
    assert.equal(canStreamCourseLesson(freeCourse, "unselected-lesson", false), false);
    assert.equal(canStreamCourseLesson(freeCourse, "unselected-lesson", true), true);
    assert.equal(canStreamCourseLesson(exclusiveCourse, "unselected-lesson", false), true);
    assert.equal(canStreamCourseLesson(exclusiveCourse, "intro", false), false);
    assert.equal(canStreamCourseLesson(exclusiveCourse, "intro", true), true);
    assert.equal(canStreamCourseLesson(draftCourse, "intro", true), false);

    const curatedPracticeCourse = {
      ...freeCourse,
      slug: "sample-practice-course",
      modules: [
        {
          id: "m2",
          title: "Practice",
          previewLessonSlug: "practice-lesson",
          lessons: [
            { ...lessons[0], slug: "prepare-data" },
            { ...lessons[1], slug: "practice-lesson" },
          ],
        },
      ],
    };
    assert.equal(toCoursePreview(curatedPracticeCourse)?.lesson.slug, "practice-lesson");
    assert.equal(toCoursePreview(curatedPracticeCourse, "prepare-data"), null);
    assert.equal(canStreamCourseLesson(curatedPracticeCourse, "practice-lesson", false), true);
    assert.equal(canStreamCourseLesson(curatedPracticeCourse, "prepare-data", false), false);
    assert.equal(canStreamCourseLesson(curatedPracticeCourse, "prepare-data", true), true);

    await withServer(async (baseUrl) => {
      // Lesson videos work for any course; unknown courses/lessons and bad slugs are 404.
      const privateObjectDir = process.env.PRIVATE_OBJECT_DIR;
      delete process.env.PRIVATE_OBJECT_DIR;
      try {
        for (const path of [
          `${freeCourseSlug}/intro`,
          `${freeCourseSlug}/unknown-lesson`,
          `unknown-course-${freeCourseSlug}/intro`,
          `${freeCourseSlug}/Invalid_Slug`,
          `${draftCourseSlug}/intro`,
        ]) {
          const videoResponse = await fetch(`${baseUrl}/api/course-videos/${path}`, {
            method: "HEAD",
          });
          assert.equal(videoResponse.status, 404, path);
        }
        const uploadResponse = await fetch(
          `${baseUrl}/api/creator/course-videos/${freeCourseSlug}/intro/upload-url`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ size: 10, contentType: "video/mp4" }),
          },
        );
        assert.equal(uploadResponse.status, 401);
      } finally {
        if (privateObjectDir !== undefined) process.env.PRIVATE_OBJECT_DIR = privateObjectDir;
      }

      const previewResponse = await fetch(
        `${baseUrl}/api/courses/${freeCourseSlug}/preview`,
      );
      assert.equal(previewResponse.status, 200);
      assert.match(
        previewResponse.headers.get("cache-control") ?? "",
        /no-store/,
      );
      const preview = (await previewResponse.json()) as {
        courseSlug: string;
        lesson: Record<string, unknown>;
      };
      assert.equal(preview.courseSlug, freeCourseSlug);
      assert.deepEqual(Object.keys(preview.lesson).sort(), [
        "content",
        "duration",
        "slug",
        "summary",
        "title",
        "youtubeUrl",
      ]);
      assert.equal(preview.lesson.slug, "intro");
      assert.equal(preview.lesson.content, "<p>Preview body</p>");
      const serializedPreview = JSON.stringify(preview);
      for (const protectedValue of [
        "knowledgeChecks",
        "correctAnswer",
        "explanation",
        "quiz",
        "passingScore",
        "progress",
        "later-lesson",
        "Later lesson body",
        "Unselected lesson body",
        "unsafe",
      ]) {
        assert.equal(serializedPreview.includes(protectedValue), false);
      }

      const freeSyllabusResponse = await fetch(
        `${baseUrl}/api/courses/${freeCourseSlug}`,
      );
      assert.equal(freeSyllabusResponse.status, 200);
      const freeSyllabus = (await freeSyllabusResponse.json()) as {
        modules: Array<{ previewLessonSlug?: string }>;
      };
      assert.deepEqual(
        freeSyllabus.modules.map((module) => module.previewLessonSlug),
        ["intro", "later-lesson"],
      );

      const selectedResponse = await fetch(
        `${baseUrl}/api/courses/${freeCourseSlug}/lessons/later-lesson/preview`,
      );
      assert.equal(selectedResponse.status, 200);
      const selectedPreview = (await selectedResponse.json()) as {
        courseSlug: string;
        lesson: Record<string, unknown>;
      };
      assert.equal(selectedPreview.courseSlug, freeCourseSlug);
      assert.deepEqual(Object.keys(selectedPreview.lesson).sort(), [
        "content",
        "duration",
        "slug",
        "summary",
        "title",
        "youtubeUrl",
      ]);
      assert.equal(selectedPreview.lesson.slug, "later-lesson");
      assert.equal(selectedPreview.lesson.content, "<p>Later lesson body</p>");
      assert.equal(selectedPreview.lesson.youtubeUrl, "https://youtu.be/aqz-KE-bpKQ");
      for (const protectedValue of ["knowledgeChecks", "correctAnswer", "quiz", "passingScore", "progress", "unsafe"]) {
        assert.equal(JSON.stringify(selectedPreview).includes(protectedValue), false);
      }

      assert.equal(
        (await fetch(`${baseUrl}/api/courses/${freeCourseSlug}/lessons/unknown-lesson/preview`)).status,
        404,
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/courses/${freeCourseSlug}/lessons/unselected-lesson/preview`)).status,
        404,
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/courses/${freeCourseSlug}/lessons/invalid_slug/preview`)).status,
        400,
      );
      const exclusivePreview = await fetch(
        `${baseUrl}/api/courses/${exclusiveCourseSlug}/lessons/later-lesson/preview`,
      );
      assert.equal(exclusivePreview.status, 200);
      assert.equal(
        ((await exclusivePreview.json()) as { lesson: { slug: string } }).lesson.slug,
        "later-lesson",
      );
      const exclusiveFirstPreview = await fetch(
        `${baseUrl}/api/courses/${exclusiveCourseSlug}/lessons/unselected-lesson/preview`,
      );
      assert.equal(exclusiveFirstPreview.status, 200);
      const exclusiveBody = await exclusiveFirstPreview.text();
      assert.equal(exclusiveBody.includes("Unselected lesson body"), true);
      assert.equal(exclusiveBody.includes("knowledgeChecks"), false);
      assert.equal(
        (await fetch(`${baseUrl}/api/courses/${exclusiveCourseSlug}/lessons/intro/preview`)).status,
        404,
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/courses/${draftCourseSlug}/lessons/later-lesson/preview`)).status,
        404,
      );

      const exclusiveCourse = await fetch(
        `${baseUrl}/api/courses/${exclusiveCourseSlug}`,
      );
      assert.equal(exclusiveCourse.status, 200);
      const protectedSyllabus = await exclusiveCourse.text();
      assert.equal(protectedSyllabus.includes("Later lesson body"), false);
      assert.equal(protectedSyllabus.includes("correctAnswer"), false);
      assert.deepEqual(
        ((JSON.parse(protectedSyllabus)) as { modules: Array<{ previewLessonSlug: string }> })
          .modules.map((module) => module.previewLessonSlug),
        ["unselected-lesson", "later-lesson"],
      );

      // A creator's persisted choice replaces the old default in the
      // syllabus, anonymous preview endpoint, and video access check.
      const updatedModules = [
        { ...modules[0], previewLessonSlug: "unselected-lesson" },
        modules[1],
      ];
      await db.update(learningContentTable)
        .set({ modules: updatedModules })
        .where(eq(learningContentTable.slug, freeCourseSlug));
      const updatedSyllabus = await fetch(`${baseUrl}/api/courses/${freeCourseSlug}`);
      assert.equal(updatedSyllabus.status, 200);
      assert.deepEqual(
        ((await updatedSyllabus.json()) as { modules: Array<{ previewLessonSlug: string }> })
          .modules.map((module) => module.previewLessonSlug),
        ["unselected-lesson", "later-lesson"],
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/courses/${freeCourseSlug}/lessons/intro/preview`)).status,
        404,
      );
      const newlySelected = await fetch(
        `${baseUrl}/api/courses/${freeCourseSlug}/lessons/unselected-lesson/preview`,
      );
      assert.equal(newlySelected.status, 200);
      assert.equal(
        ((await newlySelected.json()) as { lesson: { slug: string } }).lesson.slug,
        "unselected-lesson",
      );
      const [updatedCourse] = await db.select().from(learningContentTable)
        .where(eq(learningContentTable.slug, freeCourseSlug));
      assert.equal(canStreamCourseLesson(updatedCourse, "intro", false), false);
      assert.equal(canStreamCourseLesson(updatedCourse, "unselected-lesson", false), true);
      assert.equal(canStreamCourseLesson(updatedCourse, "intro", true), true);
    });
  } finally {
    await db
      .delete(learningContentTable)
      .where(inArray(learningContentTable.slug, [
        freeCourseSlug,
        exclusiveCourseSlug,
        draftCourseSlug,
      ]));
  }
});