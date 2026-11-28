import { randomUUID } from "node:crypto";
import { createClerkClient, type ClerkClient } from "@clerk/backend";
import { expect, test, type Page, type Response } from "@playwright/test";

type CourseSummary = {
  slug: string;
  modules: Array<{
    lessons: Array<{
      slug: string;
    }>;
  }>;
};

type TestLearner = {
  id: string;
  signInTicket: string;
};

type ProgressPayload = {
  completedLessons?: Record<string, string[]>;
};

const createdUserIds: string[] = [];
let clerk: ClerkClient | undefined;
let learners: [TestLearner, TestLearner];

function recordApplicationErrors(page: Page, errors: string[]) {
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    errors.push(`[console] ${message.text()}`);
  });

  page.on("pageerror", (error) => {
    errors.push(`[pageerror] ${error.message}`);
  });
}

async function createLearner(label: "A" | "B"): Promise<TestLearner> {
  if (!clerk) throw new Error("Clerk test client was not initialized.");

  const uniqueId = randomUUID();
  const user = await clerk.users.createUser({
    emailAddress: [`learnspace-e2e-${uniqueId}@example.com`],
    password: `LearnSpace-${uniqueId}`,
    firstName: "E2E",
    lastName: `Learner ${label}`,
    skipPasswordChecks: true,
  });
  createdUserIds.push(user.id);

  const token = await clerk.signInTokens.createSignInToken({
    userId: user.id,
    expiresInSeconds: 300,
  });

  return {
    id: user.id,
    signInTicket: token.token,
  };
}

async function signInWithTicket(page: Page, learner: TestLearner) {
  await page.goto(
    `/sign-in?__clerk_ticket=${encodeURIComponent(learner.signInTicket)}`,
  );
  await expect(page).toHaveURL(/\/learn(?:\?.*)?$/);
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
  await expect(page.getByText(/^Progress synced/)).toBeVisible();
}

function waitForCompletedLessonWrite(
  page: Page,
  courseSlug: string,
  lessonSlug: string,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      page.off("response", inspectResponse);
      reject(
        new Error("Timed out waiting for the completed lesson progress write."),
      );
    }, 30_000);

    const inspectResponse = async (response: Response) => {
      const url = new URL(response.url());
      if (
        url.pathname !== "/api/progress" ||
        response.request().method() !== "PUT" ||
        !response.ok()
      ) {
        return;
      }

      const body = (await response.json()) as ProgressPayload;
      if (!body.completedLessons?.[courseSlug]?.includes(lessonSlug)) return;

      clearTimeout(timeout);
      page.off("response", inspectResponse);
      resolve(response);
    };

    page.on("response", inspectResponse);
  });
}

test.beforeAll(async () => {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) {
    throw new Error(
      "CLERK_SECRET_KEY is required to create isolated e2e learners.",
    );
  }

  clerk = createClerkClient({ secretKey });
  learners = (await Promise.all([createLearner("A"), createLearner("B")])) as [
    TestLearner,
    TestLearner,
  ];
});

test.afterAll(async () => {
  if (!clerk) return;
  await Promise.allSettled(
    createdUserIds.map((userId) => clerk.users.deleteUser(userId)),
  );
});

test("keeps completed lesson progress with its Clerk learner", async ({
  page,
  context,
}, testInfo) => {
  const applicationErrors: string[] = [];
  recordApplicationErrors(page, applicationErrors);

  try {
    await signInWithTicket(page, learners[0]);

    const coursesResponse = await context.request.get("/api/courses");
    expect(coursesResponse.ok()).toBe(true);
    const courses = (await coursesResponse.json()) as CourseSummary[];
    const course = courses.find((candidate) =>
      candidate.modules.some((module) => module.lessons.length > 0),
    );
    expect(
      course,
      "The catalogue needs at least one lesson for this test.",
    ).toBeTruthy();

    const lesson = course!.modules.flatMap((module) => module.lessons)[0];
    await page.goto(`/course/${course!.slug}/lesson/${lesson.slug}`);
    await expect(
      page.getByRole("button", { name: "Mark as Complete" }),
    ).toBeVisible();

    const completedWrite = waitForCompletedLessonWrite(
      page,
      course!.slug,
      lesson.slug,
    );
    await page.getByRole("button", { name: "Mark as Complete" }).click();
    expect((await completedWrite).status()).toBe(200);

    await page.reload();
    await expect(page.getByRole("button", { name: "Completed" })).toBeVisible();

    const learnerAProgress = await context.request.get("/api/progress");
    expect(learnerAProgress.status()).toBe(200);
    const learnerABody = (await learnerAProgress.json()) as ProgressPayload;
    expect(learnerABody.completedLessons?.[course!.slug]).toContain(
      lesson.slug,
    );

    await page.goto("/learn");
    const closeDevelopmentBanner = page.getByRole("button", {
      name: "Close banner",
    });
    if (await closeDevelopmentBanner.isVisible()) {
      await closeDevelopmentBanner.click();
    }
    await page.getByRole("button", { name: "Log out" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
    await expect(
      page.getByRole("button", { name: "Log in to sync" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Master spatial data/i }),
    ).toBeVisible();

    await signInWithTicket(page, learners[1]);

    const learnerBProgress = await context.request.get("/api/progress");
    expect(learnerBProgress.status()).toBe(200);
    const learnerBBody = (await learnerBProgress.json()) as ProgressPayload;
    expect(learnerBBody.completedLessons?.[course!.slug] ?? []).not.toContain(
      lesson.slug,
    );

    await page.goto(`/course/${course!.slug}/lesson/${lesson.slug}`);
    await expect(
      page.getByRole("button", { name: "Mark as Complete" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Completed" })).toHaveCount(
      0,
    );
  } finally {
    await testInfo.attach("application-console-errors", {
      body: Buffer.from(
        applicationErrors.length > 0
          ? applicationErrors.join("\n")
          : "No application console errors recorded.",
      ),
      contentType: "text/plain",
    });
  }

  expect(
    applicationErrors,
    "Application console errors were recorded.",
  ).toEqual([]);
});
