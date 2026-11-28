import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { after, before, it } from "node:test";
import { clerkClient, type ExpressRequestWithAuth } from "@clerk/express";
import { ListAdminCourseAnnouncementsResponse, type CreatorCourseInput } from "@workspace/api-zod";
import { db, pool, usersTable, learningContentTable, courseAnnouncementsTable, courseAnnouncementDeliveriesTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import express from "express";
import creatorRouter from "./creator-courses";
import announcementAdminRouter from "./admin-course-announcements";

const runId = crypto.randomUUID();
const creatorId = `announcement-creator-${runId}`;
const learnerId = `announcement-learner-${runId}`;
const slugs: string[] = [];
const originalGetUser = clerkClient.users.getUser.bind(clerkClient.users);
const previousCreatorIds = process.env.LEARNING_CONTENT_ADMIN_USER_IDS;

function input(slug: string, status: "draft" | "published"): CreatorCourseInput {
  return {
    slug, status, title: "Kursus baru", shortDescription: "Ringkasan", description: "Deskripsi",
    type: "course", topic: "SIG", language: "id", difficulty: "beginner",
    estimatedTime: "1 jam", outcomes: ["Belajar SIG"], featured: false,
    accent: "bg-orange-500", accessLevel: "free", sortOrder: 0,
    modules: [{
      id: "module-one", title: "Modul", description: "Deskripsi modul",
      lessons: [{
        slug: "lesson-one", title: "Pelajaran", duration: "10 min",
        summary: "Ringkasan", content: "<p>Materi pelajaran yang lengkap.</p>",
        youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        knowledgeChecks: [],
      }],
    }],
  };
}

before(async () => {
  process.env.LEARNING_CONTENT_ADMIN_USER_IDS = creatorId;
  await db.insert(usersTable).values([{ id: creatorId, role: "admin" }, { id: learnerId }]);
  clerkClient.users.getUser = (async (userId: string) => ({
    id: userId, primaryEmailAddressId: `email-${userId}`,
    emailAddresses: [{ id: `email-${userId}`, emailAddress: `${userId}@example.test`, verification: { status: "verified" } }],
  })) as typeof clerkClient.users.getUser;
});

after(async () => {
  clerkClient.users.getUser = originalGetUser;
  if (previousCreatorIds === undefined) delete process.env.LEARNING_CONTENT_ADMIN_USER_IDS;
  else process.env.LEARNING_CONTENT_ADMIN_USER_IDS = previousCreatorIds;
  if (slugs.length) await db.delete(learningContentTable).where(inArray(learningContentTable.slug, slugs));
  await db.delete(usersTable).where(inArray(usersTable.id, [creatorId, learnerId]));
  await pool.end();
});

async function withServer(run: (url: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.header("x-test-user");
    const fakeAuth = {
      userId: userId ?? null, sessionClaims: userId ? { userId } : null,
      sessionId: userId ? `session-${userId}` : null, sessionStatus: userId ? "active" : null,
      actor: null, tokenType: "session_token", orgId: null, orgRole: null, orgSlug: null,
      orgPermissions: null, factorVerificationAge: null, isAuthenticated: Boolean(userId),
      getToken: async () => null, has: () => false, debug: () => ({}),
    };
    (req as ExpressRequestWithAuth).auth = Object.assign(
      () => fakeAuth as ReturnType<ExpressRequestWithAuth["auth"]>,
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { log: { info() {}, warn() {}, error() {} } });
    next();
  });
  app.use(creatorRouter);
  app.use(announcementAdminRouter);
  const server = http.createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function save(base: string, body: CreatorCourseInput, method: "POST" | "PUT", userId = creatorId) {
  return fetch(`${base}/creator/courses${method === "PUT" ? `/${body.slug}` : ""}`, {
    method, headers: { "Content-Type": "application/json", "x-test-user": userId },
    body: JSON.stringify(body),
  });
}

it("queues first publication via the creator API, not drafts, edits, republishing, or unauthorized writes", async () => {
  await withServer(async (url) => {
    const slug = `announcement-api-${runId}`;
    slugs.push(slug);
    const draft = input(slug, "draft");
    assert.equal((await save(url, draft, "POST", learnerId)).status, 403);
    assert.equal((await save(url, draft, "POST")).status, 201);
    const [course] = await db.select().from(learningContentTable).where(eq(learningContentTable.slug, slug));
    assert.equal((await db.select().from(courseAnnouncementsTable).where(eq(courseAnnouncementsTable.courseId, course.id))).length, 0);
    const published = input(slug, "published");
    assert.equal((await save(url, published, "PUT")).status, 200);
    const queued = await db.select().from(courseAnnouncementDeliveriesTable).where(eq(courseAnnouncementDeliveriesTable.courseId, course.id));
    assert.ok(queued.some((row) => row.userId === learnerId));
    assert.equal((await save(url, { ...published, title: "Judul diperbarui" }, "PUT")).status, 200);
    assert.equal((await save(url, draft, "PUT")).status, 200);
    assert.equal((await save(url, published, "PUT")).status, 200);
    const again = await db.select().from(courseAnnouncementDeliveriesTable).where(eq(courseAnnouncementDeliveriesTable.courseId, course.id));
    assert.equal(again.length, queued.length);
  });
});

it("also queues courses created as published, but invalid publication queues nothing", async () => {
  await withServer(async (url) => {
    const slug = `announcement-direct-${runId}`;
    slugs.push(slug);
    assert.equal((await save(url, input(slug, "published"), "POST")).status, 201);
    const [course] = await db.select().from(learningContentTable).where(eq(learningContentTable.slug, slug));
    assert.ok((await db.select().from(courseAnnouncementDeliveriesTable).where(eq(courseAnnouncementDeliveriesTable.courseId, course.id))).length > 0);
    const invalidSlug = `announcement-invalid-${runId}`;
    slugs.push(invalidSlug);
    assert.equal((await save(url, { ...input(invalidSlug, "published"), modules: [] }, "POST")).status, 400);
    assert.equal((await db.select().from(learningContentTable).where(eq(learningContentTable.slug, invalidSlug))).length, 0);
  });
});

it("restricts announcement overview/retry to administrators, validates inputs, and prevents development sends", async () => {
  await withServer(async (url) => {
    const slug = `announcement-admin-${runId}`;
    slugs.push(slug);
    assert.equal((await save(url, input(slug, "published"), "POST")).status, 201);
    const [course] = await db.select().from(learningContentTable).where(eq(learningContentTable.slug, slug));
    const path = "/admin/course-announcements";
    const request = (suffix = "", userId?: string, method = "GET") => fetch(`${url}${path}${suffix}`, {
      method, headers: userId ? { "x-test-user": userId } : {},
    });
    assert.equal((await request()).status, 401);
    assert.equal((await request("", learnerId)).status, 403);
    assert.equal((await request(`/${course.id}/retry`, undefined, "POST")).status, 401);
    assert.equal((await request(`/${course.id}/retry`, learnerId, "POST")).status, 403);
    assert.equal((await request("?page=1.5", creatorId)).status, 400);
    assert.equal((await request("?page=10001", creatorId)).status, 400);
    assert.equal((await request("/bad/retry", creatorId, "POST")).status, 400);
    assert.equal((await request("/2147483647/retry", creatorId, "POST")).status, 404);
    // Old uncertain attempts cannot safely be resent, even by an administrator.
    await db.update(courseAnnouncementDeliveriesTable).set({
      lastError: "Legacy uncertain send", recipientEmail: "announcement@example.test", attemptedAt: new Date(),
    }).where(eq(courseAnnouncementDeliveriesTable.courseId, course.id));
    const response = await request("", creatorId);
    assert.equal(response.status, 200);
    const overview = ListAdminCourseAnnouncementsResponse.parse(await response.json());
    const row = overview.courses.find((item: { courseId: number }) => item.courseId === course.id);
    assert.ok(row);
    assert.ok(row.failed > 0);
    assert.equal(row.pending, 0);
    assert.equal(row.retryable, 0);
    assert.equal(row.blocked, row.failed);
    assert.equal(row.recentErrors.length, Math.min(5, row.failed));
    assert.equal((await request(`/${course.id}/retry`, creatorId, "POST")).status, 200);
    assert.deepEqual(await (await request(`/${course.id}/retry`, creatorId, "POST")).json(), { sent: 0, failed: 0, suppressed: 0 });
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      assert.equal((await request(`/${course.id}/retry`, creatorId, "POST")).status, 503);
      assert.equal(ListAdminCourseAnnouncementsResponse.parse(await (await request("", creatorId)).json()).sendingEnabled, false);
    } finally {
      process.env.NODE_ENV = previous;
    }
    await db.update(learningContentTable).set({ status: "draft" }).where(eq(learningContentTable.id, course.id));
    assert.equal((await request(`/${course.id}/retry`, creatorId, "POST")).status, 409);
  });
});