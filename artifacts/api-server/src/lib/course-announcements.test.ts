import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import {
  db, pool, usersTable, learningContentTable,
  courseAnnouncementsTable, courseAnnouncementDeliveriesTable,
} from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  recordCoursePublication, deliverCourseAnnouncements,
  courseUpdatesEnabled, courseAnnouncementEmail,
  isSafeAnnouncementRetry,
} from "./course-announcements";
import { listAdminCourseAnnouncements } from "./admin-course-announcements";

const users: string[] = [];
const courses: number[] = [];
const recipient = (enabled = true, verified = true) => ({
  unsafeMetadata: { notificationPreferences: { courseUpdates: enabled } },
  emailAddresses: [{ id: "primary", emailAddress: "announcement@example.test", verification: { status: verified ? "verified" : "unverified" } }],
  primaryEmailAddressId: "primary",
});

async function fixture() {
  const userId = `announcement-test-${randomUUID()}`;
  users.push(userId);
  await db.insert(usersTable).values({ id: userId });
  const [course] = await db.insert(learningContentTable).values({
    slug: `announcement-${randomUUID()}`, title: "Kursus <baru>",
    shortDescription: 'Ringkasan <script>alert("test")</script>',
    description: "Test", type: "course", topic: "SIG", language: "id",
    difficulty: "beginner", estimatedTime: "1 jam", accent: "bg-orange-500",
    outcomes: [], modules: [], status: "published",
  }).returning();
  courses.push(course.id);
  return { userId, course };
}

async function pending(courseId: number, userId: string) {
  const [row] = await db.select().from(courseAnnouncementDeliveriesTable)
    .where(and(eq(courseAnnouncementDeliveriesTable.courseId, courseId), eq(courseAnnouncementDeliveriesTable.userId, userId)));
  return row;
}

describe("Course publication announcement outbox", { concurrency: 1 }, () => {
  it("snapshots existing users once; later signups and republishing get no extra deliveries", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, true));
    assert.ok(await pending(course.id, userId));
    const laterUser = `announcement-later-${randomUUID()}`;
    users.push(laterUser);
    await db.insert(usersTable).values({ id: laterUser });
    await Promise.all([
      db.transaction((tx) => recordCoursePublication(tx, course, true)),
      db.transaction((tx) => recordCoursePublication(tx, course, true)),
    ]);
    assert.equal(await pending(course.id, laterUser), undefined);
    assert.equal((await db.select().from(courseAnnouncementsTable).where(eq(courseAnnouncementsTable.courseId, course.id))).length, 1);
  });

  it("records old published courses without retroactive mail, including republishing", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, false));
    await db.transaction((tx) => recordCoursePublication(tx, course, true));
    assert.equal(await pending(course.id, userId), undefined);
  });

  it("rolls publication and announcement back together", async () => {
    const { course, userId } = await fixture();
    await assert.rejects(db.transaction(async (tx) => {
      await recordCoursePublication(tx, course, true);
      throw new Error("publication transaction failed");
    }));
    assert.equal(await pending(course.id, userId), undefined);
  });

  it("retries failed sends and sends only once with concurrent workers", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, true));
    const options = { onlyCourseIds: [course.id], onlyUserIds: [userId], loadRecipient: async () => recipient() };
    const failure = await deliverCourseAnnouncements({
      ...options, notify: async () => { throw new Error("provider unavailable"); },
    });
    assert.equal(failure.failed, 1);
    assert.equal((await pending(course.id, userId))?.sentAt, null);
    assert.ok((await pending(course.id, userId))?.attemptedAt);
    let count = 0;
    const notify = async () => { count++; await new Promise((resolve) => setTimeout(resolve, 30)); };
    await Promise.all([
      deliverCourseAnnouncements({ ...options, notify }),
      deliverCourseAnnouncements({ ...options, notify }),
    ]);
    assert.equal(count, 1);
    assert.ok((await pending(course.id, userId))?.sentAt);
    await deliverCourseAnnouncements({ ...options, notify });
    assert.equal(count, 1);
  });

  it("checks opt-outs at delivery time and suppresses disabled accounts", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, true));
    const options = { onlyCourseIds: [course.id], onlyUserIds: [userId] };
    const summary = await deliverCourseAnnouncements({
      ...options, loadRecipient: async () => recipient(false),
      notify: async () => { assert.fail("opted-out user must not receive email"); },
    });
    assert.equal(summary.suppressed, 1);
    assert.ok((await pending(course.id, userId))?.suppressedAt);
    const disabled = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, disabled.course, true));
    await db.update(usersTable).set({ disabledAt: new Date() }).where(eq(usersTable.id, disabled.userId));
    const disabledSummary = await deliverCourseAnnouncements({
      onlyCourseIds: [disabled.course.id], onlyUserIds: [disabled.userId],
      loadRecipient: async () => { assert.fail("disabled user must not be queried"); },
      notify: async () => { assert.fail("disabled user must not receive email"); },
    });
    assert.equal(disabledSummary.suppressed, 1);
  });

  it("does not send while unpublished, and leaves missing verified emails or preference failures queued", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, true));
    const options = {
      onlyCourseIds: [course.id], onlyUserIds: [userId],
      notify: async () => { assert.fail("no verified recipient"); },
    };
    await db.update(learningContentTable).set({ status: "draft" }).where(eq(learningContentTable.id, course.id));
    assert.deepEqual(await deliverCourseAnnouncements({ ...options, loadRecipient: async () => recipient() }), { sent: 0, suppressed: 0, failed: 0 });
    await db.update(learningContentTable).set({ status: "published" }).where(eq(learningContentTable.id, course.id));
    assert.equal((await deliverCourseAnnouncements({ ...options, loadRecipient: async () => recipient(true, false) })).failed, 1);
    assert.equal((await deliverCourseAnnouncements({ ...options, loadRecipient: async () => { throw new Error("Clerk unavailable"); } })).failed, 1);
    assert.equal((await pending(course.id, userId))?.suppressedAt, null);
  });

  it("escapes creator content, explains exclusive access, and links to notifications", () => {
    const original = process.env.LEARNING_PASS_PUBLIC_URL;
    process.env.LEARNING_PASS_PUBLIC_URL = "https://platform.example";
    try {
      const email = courseAnnouncementEmail({
        courseId: 1, title: "<img src=x>", slug: "new-course",
        shortDescription: "<script>alert(1)</script>", accessLevel: "exclusive", publishedAt: new Date(),
      });
      assert.ok(email.html.includes("&lt;img"));
      assert.ok(!email.html.includes("<script>"));
      assert.ok(email.html.includes("https://platform.example/course/new-course"));
      assert.ok(email.html.includes("/profile/notifications"));
      assert.ok(email.html.includes("Learning Pass"));
      assert.equal(courseUpdatesEnabled({ notificationPreferences: { courseUpdates: false } }), false);
      assert.equal(courseUpdatesEnabled(undefined), true);
    } finally {
      if (original === undefined) delete process.env.LEARNING_PASS_PUBLIC_URL;
      else process.env.LEARNING_PASS_PUBLIC_URL = original;
    }
  });

  it("exposes disjoint counts, recent errors and zero-audience announcements", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, false));
    const extraIds = Array.from({ length: 4 }, () => `announcement-count-${randomUUID()}`);
    users.push(...extraIds);
    await db.insert(usersTable).values(extraIds.map((id) => ({ id })));
    await db.insert(courseAnnouncementDeliveriesTable).values([
      { courseId: course.id, userId, sentAt: new Date(), lastError: "stale error" },
      { courseId: course.id, userId: extraIds[0] },
      { courseId: course.id, userId: extraIds[1], suppressedAt: new Date(), lastError: "stale error" },
      { courseId: course.id, userId: extraIds[2], lastError: "No verified email", attemptedAt: new Date() },
      { courseId: course.id, userId: extraIds[3], lastError: "Resend rejected the email (HTTP 500): sensitive@example.test",
        attemptedAt: new Date(), recipientEmail: "announcement@example.test",
        firstSendAttemptAt: new Date(Date.now() - 24 * 3600_000) },
    ]);
    const overview = await listAdminCourseAnnouncements(1);
    const row = overview.courses.find((item) => item.courseId === course.id)!;
    assert.ok(row);
    assert.deepEqual([row.sent, row.pending, row.suppressed, row.failed, row.retryable, row.blocked], [1, 1, 1, 2, 1, 1]);
    assert.equal(row.recentErrors.length, 2);
    assert.ok(!JSON.stringify(row).includes("sensitive@example.test"));
    await db.update(learningContentTable).set({ status: "draft" }).where(eq(learningContentTable.id, course.id));
    const unpublished = (await listAdminCourseAnnouncements(1)).courses.find((item) => item.courseId === course.id)!;
    assert.equal(unpublished.retryable, 0);
    assert.equal(unpublished.blocked, 2);
    const empty = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, empty.course, false));
    const zero = (await listAdminCourseAnnouncements(1)).courses.find((item) => item.courseId === empty.course.id)!;
    assert.deepEqual([zero.sent, zero.pending, zero.suppressed, zero.failed], [0, 0, 0, 0]);
  });

  it("retries only failures, preserves sent/suppressed/pending rows, and rechecks opt-outs", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, false));
    const extraIds = Array.from({ length: 3 }, () => `announcement-safe-${randomUUID()}`);
    users.push(...extraIds);
    await db.insert(usersTable).values(extraIds.map((id) => ({ id })));
    const sentAt = new Date();
    const suppressedAt = new Date();
    await db.insert(courseAnnouncementDeliveriesTable).values([
      { courseId: course.id, userId, lastError: "Clerk unavailable" },
      { courseId: course.id, userId: extraIds[0], sentAt },
      { courseId: course.id, userId: extraIds[1], suppressedAt },
      { courseId: course.id, userId: extraIds[2] },
    ]);
    const result = await deliverCourseAnnouncements({
      onlyCourseIds: [course.id], onlyFailed: true,
      loadRecipient: async () => recipient(false),
      notify: async () => assert.fail("Opt-out must prevent retry delivery"),
    });
    assert.deepEqual(result, { sent: 0, suppressed: 1, failed: 0 });
    assert.ok((await pending(course.id, userId)).suppressedAt);
    assert.equal((await pending(course.id, extraIds[0])).sentAt!.getTime(), sentAt.getTime());
    assert.equal((await pending(course.id, extraIds[1])).suppressedAt!.getTime(), suppressedAt.getTime());
    assert.equal((await pending(course.id, extraIds[2])).attemptedAt, null);
  });

  it("commits uncertainty before dispatch and never renews the duplicate-protection deadline", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, false));
    await db.insert(courseAnnouncementDeliveriesTable).values({ courseId: course.id, userId, lastError: "failed" });
    const options = { onlyCourseIds: [course.id], onlyUserIds: [userId], onlyFailed: true, loadRecipient: async () => recipient() };
    await deliverCourseAnnouncements({ ...options, notify: async () => {
      // A separate DB connection can already see the durable dispatch intent.
      assert.ok((await pending(course.id, userId)).firstSendAttemptAt);
      throw new Error("provider may have accepted but connection was lost");
    } });
    const first = (await pending(course.id, userId)).firstSendAttemptAt!.getTime();
    await deliverCourseAnnouncements({ ...options, notify: async () => { throw new Error("still uncertain"); } });
    assert.equal((await pending(course.id, userId)).firstSendAttemptAt!.getTime(), first);
    await db.update(courseAnnouncementDeliveriesTable).set({ firstSendAttemptAt: new Date(Date.now() - 24 * 3600_000) })
      .where(and(eq(courseAnnouncementDeliveriesTable.courseId, course.id), eq(courseAnnouncementDeliveriesTable.userId, userId)));
    assert.deepEqual(await deliverCourseAnnouncements({
      ...options, notify: async () => assert.fail("Expired uncertain delivery must not send"),
    }), { sent: 0, suppressed: 0, failed: 0 });
    assert.equal(isSafeAnnouncementRetry({ firstSendAttemptAt: null, recipientEmail: "legacy@example.test" }), false);
    assert.equal(isSafeAnnouncementRetry({ firstSendAttemptAt: null, recipientEmail: null }), true);
  });

  it("respects another process's advisory lock and bounds administrator retry batches", async () => {
    const { course, userId } = await fixture();
    await db.transaction((tx) => recordCoursePublication(tx, course, false));
    const extraIds = Array.from({ length: 24 }, () => `announcement-batch-${randomUUID()}`);
    users.push(...extraIds);
    await db.insert(usersTable).values(extraIds.map((id) => ({ id })));
    await db.insert(courseAnnouncementDeliveriesTable).values([userId, ...extraIds].map((id) => ({
      courseId: course.id, userId: id, lastError: "Temporary failure",
    })));
    const options = {
      onlyCourseIds: [course.id], onlyFailed: true,
      loadRecipient: async () => recipient(),
      notify: async () => {},
    };
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${course.id}, hashtext(${userId}))`);
      assert.deepEqual(await deliverCourseAnnouncements({
        ...options, onlyUserIds: [userId],
        notify: async () => assert.fail("Another process owns this delivery"),
      }), { sent: 0, suppressed: 0, failed: 0 });
    });
    assert.equal((await deliverCourseAnnouncements({ ...options, batchLimit: 20 })).sent, 20);
    assert.equal((await deliverCourseAnnouncements({ ...options, batchLimit: 20 })).sent, 5);
    assert.deepEqual(await deliverCourseAnnouncements(options), { sent: 0, suppressed: 0, failed: 0 });
  });
});

after(async () => {
  if (courses.length) await db.delete(learningContentTable).where(inArray(learningContentTable.id, courses));
  if (users.length) await db.delete(usersTable).where(inArray(usersTable.id, users));
  await pool.end();
});