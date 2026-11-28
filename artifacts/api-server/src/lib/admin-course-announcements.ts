import {
  db, courseAnnouncementsTable as announcements,
  courseAnnouncementDeliveriesTable as deliveries, learningContentTable,
} from "@workspace/db";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  announcementErrorMessage, isSafeAnnouncementRetry, safeAnnouncementRetrySql,
} from "./course-announcements";

export async function listAdminCourseAnnouncements(page: number) {
  const pageSize = 20;
  const active = and(isNull(deliveries.sentAt), isNull(deliveries.suppressedAt));
  const failed = and(active, isNotNull(deliveries.lastError));
  const retryable = and(failed, safeAnnouncementRetrySql(), eq(learningContentTable.status, "published"));
  // Count only real recipient rows; left-joined zero-audience events stay zero.
  const count = (condition: ReturnType<typeof and>) =>
    sql<number>`count(${deliveries.userId}) filter (where ${condition})::int`;
  const [totalRow] = await db.select({ total: sql<number>`count(*)::int` }).from(announcements);
  const rows = await db.select({
    courseId: announcements.courseId, title: announcements.title, slug: announcements.slug,
    publishedAt: announcements.publishedAt, courseStatus: learningContentTable.status,
    sent: count(isNotNull(deliveries.sentAt)),
    suppressed: count(and(isNull(deliveries.sentAt), isNotNull(deliveries.suppressedAt))),
    pending: count(and(active, isNull(deliveries.lastError))),
    failed: count(failed), retryable: count(retryable),
  }).from(announcements)
    .innerJoin(learningContentTable, eq(announcements.courseId, learningContentTable.id))
    .leftJoin(deliveries, eq(announcements.courseId, deliveries.courseId))
    .groupBy(announcements.courseId, learningContentTable.id)
    .orderBy(desc(announcements.publishedAt), desc(announcements.courseId))
    .limit(pageSize).offset((page - 1) * pageSize);
  const courses = await Promise.all(rows.map(async (row) => {
    const errors = await db.select({
      userId: deliveries.userId, attemptedAt: deliveries.attemptedAt,
      lastError: deliveries.lastError, firstSendAttemptAt: deliveries.firstSendAttemptAt,
      recipientEmail: deliveries.recipientEmail,
    }).from(deliveries)
      .where(and(eq(deliveries.courseId, row.courseId), failed))
      .orderBy(desc(deliveries.attemptedAt), deliveries.userId).limit(5);
    return {
      ...row, publishedAt: row.publishedAt.toISOString(),
      blocked: row.failed - row.retryable,
      recentErrors: errors.map((error) => ({
        userId: error.userId, attemptedAt: error.attemptedAt?.toISOString() ?? null,
        message: announcementErrorMessage(error.lastError),
        retryable: row.courseStatus === "published" && isSafeAnnouncementRetry(error),
      })),
    };
  }));
  return { courses, page, pageSize, total: totalRow.total, sendingEnabled: process.env.NODE_ENV === "production" };
}
