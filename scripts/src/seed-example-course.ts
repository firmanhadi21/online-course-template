/**
 * Adds one example course so a fresh install has something to click through: `pnpm db:seed`.
 * Running it again updates the same course (matched by slug). Delete it from the creator dashboard when you have
 * your own courses, or edit this file as a starting point.
 *
 * Course structure (the same JSON the creator editor writes):
 *   modules[] → { id, title, description?, previewLessonSlug?, isFree?, lessons[], quiz? }
 *   lessons[] → { slug, title, duration, summary, content (HTML), youtubeUrl?, knowledgeChecks? }
 *   quiz      → { title, description, passingScore?, questions[{ id, question, options[], correctAnswer, explanation }] }
 * accessLevel "free" = everyone; "exclusive" = Learning Pass holders, except modules with isFree and each module's
 * preview lesson.
 */
import { db, learningContentTable, pool } from "@workspace/db";

const q = (id: string, question: string, options: string[], correctAnswer: number, explanation: string) => ({
  id, question, options, correctAnswer, explanation,
});

const course = {
  slug: "getting-started",
  title: "Getting Started: Build Your First Course",
  shortDescription: "A short example course that shows every lesson feature of the platform.",
  description:
    "This example course demonstrates modules, lessons with video, free and exclusive content, and quizzes. " +
    "Open it as a learner, then open it in the creator editor to see how it is built.",
  type: "Course",
  topic: "Platform",
  language: "English",
  difficulty: "Beginner",
  estimatedTime: "20 min",
  featured: true,
  accent: "bg-chart-1",
  accessLevel: "exclusive",
  status: "published",
  publishedAt: new Date(),
  sortOrder: 0,
  outcomes: [
    "Find your way around a course as a learner",
    "Know which lessons are free and which need a Learning Pass",
    "Create and publish your own course from the creator dashboard",
  ],
  modules: [
    {
      id: "m1",
      title: "Welcome",
      description: "Open to everyone who signs in.",
      isFree: true,
      lessons: [
        {
          slug: "welcome",
          title: "Welcome to the platform",
          duration: "3 min",
          summary: "What a course looks like, and how your progress is saved.",
          youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          content:
            "<p>Each lesson has an optional video, a text body written in the creator editor, and optional " +
            "knowledge checks. Your progress is saved to your account, so you can continue on another device.</p>" +
            "<blockquote>Replace this video link with your own in the creator editor.</blockquote>",
          knowledgeChecks: [
            q("m1-progress", "Where is your learning progress saved?",
              ["Only in this browser", "In your account", "Nowhere"], 1,
              "Signed-in learners keep their progress across devices."),
          ],
        },
        {
          slug: "how-access-works",
          title: "Free, preview and exclusive lessons",
          duration: "4 min",
          summary: "How the Learning Pass, free modules and preview lessons fit together.",
          content:
            "<ul><li><strong>Free course</strong>: every lesson is open.</li>" +
            "<li><strong>Exclusive course</strong>: lessons need a Learning Pass, except modules marked free and " +
            "each module's preview lesson.</li>" +
            "<li>Admins can also grant a Learning Pass by hand, without payment.</li></ul>",
        },
      ],
      quiz: {
        title: "Quiz: Welcome",
        description: "Two questions about access.",
        passingScore: 50,
        questions: [
          q("m1-free", "In an exclusive course, which lessons can anyone signed in open?",
            ["None", "Lessons in free modules and each module's preview lesson", "All lessons"], 1,
            "Free modules and preview lessons let learners try the course first."),
          q("m1-grant", "Can a learner get a Learning Pass without paying?",
            ["No", "Yes, an admin can grant it"], 1, "Manual grants are useful for scholarships and staff."),
        ],
      },
    },
    {
      id: "m2",
      title: "Your first course",
      description: "Needs a Learning Pass (the first lesson is a free preview).",
      previewLessonSlug: "creator-dashboard",
      lessons: [
        {
          slug: "creator-dashboard",
          title: "The creator dashboard",
          duration: "5 min",
          summary: "Create a course, add modules and lessons, and publish it.",
          content:
            "<ol><li>Sign in with an email listed in <code>LEARNING_CONTENT_ADMIN_EMAILS</code>.</li>" +
            "<li>Open <em>Creator</em> in the navigation bar and choose <em>New draft</em>.</li>" +
            "<li>Add modules and lessons; paste a YouTube link to show a video above the lesson text.</li>" +
            "<li>Save changes (the course stays a draft), check it, then publish.</li></ol>",
        },
        {
          slug: "make-it-yours",
          title: "Make the platform yours",
          duration: "5 min",
          summary: "Name, logo, languages, prices and optional features.",
          content:
            "<p>Edit <code>lib/site-config/site.config.ts</code> for the name, logo, hero text, default language and " +
            "Learning Pass price. Payments, email and Discord switch on when their keys are set (see " +
            "<code>.env.example</code>).</p>",
          knowledgeChecks: [
            q("m2-config", "Where do you change the platform name?",
              ["In every page", "lib/site-config/site.config.ts", "In the database"], 1,
              "One config file feeds every page, email and the browser title."),
          ],
        },
      ],
    },
  ],
};

await db
  .insert(learningContentTable)
  .values(course)
  .onConflictDoUpdate({ target: learningContentTable.slug, set: { ...course, updatedAt: new Date() } });
console.log(`Example course "${course.title}" saved (slug ${course.slug}).`);
await pool.end();
