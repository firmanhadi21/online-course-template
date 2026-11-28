import { clerkClient } from "@clerk/express";
import {
  courseAnnouncementDeliveriesTable as deliveries,
  courseAnnouncementsTable as announcements,
  db, learningContentTable, usersTable,
  type LearningContent, type CourseAnnouncement,
} from "@workspace/db";
import { and, asc, eq, inArray, isNull, isNotNull, sql } from "drizzle-orm";
import { getVerifiedPrimaryEmail, type ClerkEmailAddress } from "./content-admin";
import { site } from "@workspace/site-config";
import { sendEmail } from "./email";
import { m } from "./i18n";
import { logger } from "./logger";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Called inside the same transaction as publication. The unique course ID
 * makes edits and concurrent republishing harmless. Record older published
 * courses with announce=false so editing them never sends retroactive mail.
 */
export async function recordCoursePublication(
  tx: Transaction, course: LearningContent, announce: boolean,
): Promise<void> {
  const [event] = await tx.insert(announcements).values({
    courseId: course.id, title: course.title, slug: course.slug,
    shortDescription: course.shortDescription, accessLevel: course.accessLevel,
  }).onConflictDoNothing().returning();
  if (!event || !announce) return;

  // Snapshot existing accounts at publication, not at the later delivery tick.
  await tx.execute(sql`
    insert into ${deliveries} (course_id, user_id)
    select ${course.id}, ${usersTable.id} from ${usersTable}
    where ${usersTable.disabledAt} is null
    on conflict do nothing
  `);
}

export function courseUpdatesEnabled(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return true;
  const preferences = (metadata as Record<string, unknown>).notificationPreferences;
  return !preferences || typeof preferences !== "object" || Array.isArray(preferences)
    || (preferences as Record<string, unknown>).courseUpdates !== false;
}

type ClerkRecipient = {
  emailAddresses: ClerkEmailAddress[];
  primaryEmailAddressId?: string | null;
  unsafeMetadata: unknown;
  banned?: boolean;
  locked?: boolean;
};

export async function loadCourseAnnouncementRecipient(userId: string): Promise<ClerkRecipient> {
  if (userId.startsWith("user_")) return clerkClient.users.getUser(userId);
  // Migrated accounts retain the original local ID in Clerk externalId.
  const matches = await clerkClient.users.getUserList({ externalId: [userId], limit: 2 });
  if (matches.data.length !== 1) throw new Error("Cannot resolve announcement recipient identity");
  return matches.data[0]!;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

function publicUrl(path: string): string {
  const base = process.env.LEARNING_PASS_PUBLIC_URL;
  if (!base) throw new Error("LEARNING_PASS_PUBLIC_URL is required for course announcement emails");
  const url = new URL(path, base);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Course announcement public URL must use HTTPS without credentials");
  }
  return url.href;
}

export function courseAnnouncementEmail(event: CourseAnnouncement) {
  const title = escapeHtml(event.title);
  const courseUrl = escapeHtml(publicUrl(`/course/${encodeURIComponent(event.slug)}`));
  const preferencesUrl = escapeHtml(publicUrl("/profile/notifications"));
  const siteName = escapeHtml(site.name);
  return {
    subject: m("email.courseAnnouncement.subject", { title: event.title }),
    html: `<p>${m("email.courseAnnouncement.intro", { site: siteName })}</p>` +
      `<h2>${title}</h2><p>${escapeHtml(event.shortDescription)}</p>` +
      `<p>${event.accessLevel === "exclusive" ? m("email.courseAnnouncement.exclusive") : m("email.courseAnnouncement.free")}</p>` +
      `<p><a href="${courseUrl}">${m("email.courseAnnouncement.cta")}</a></p>` +
      `<p style="color:#666;font-size:12px">${m("email.courseAnnouncement.footer", { site: siteName })}` +
      `<a href="${preferencesUrl}">${m("email.courseAnnouncement.manage")}</a>.</p>`,
  };
}

type Notify = (event: CourseAnnouncement, email: string, userId: string) => Promise<void>;
async function notifyCourseAnnouncement(event: CourseAnnouncement, email: string, userId: string) {
  await sendEmail({
    to: email, ...courseAnnouncementEmail(event),
    idempotencyKey: `course-announcement-${event.courseId}-${userId}`,
  });
}

// Leave a one-hour margin before Resend's 24-hour idempotency expiry.
export const SAFE_RETRY_HOURS = 23;
export function safeAnnouncementRetrySql() {
  return sql`(
    (${deliveries.firstSendAttemptAt} is null and ${deliveries.recipientEmail} is null)
    or ${deliveries.firstSendAttemptAt} > now() - interval '23 hours'
  )`;
}

export function isSafeAnnouncementRetry(row: {
  firstSendAttemptAt: Date | null; recipientEmail: string | null;
}, now = Date.now()): boolean {
  return row.firstSendAttemptAt
    ? row.firstSendAttemptAt.getTime() > now - SAFE_RETRY_HOURS * 3600_000
    : row.recipientEmail === null;
}

export function announcementErrorMessage(error: unknown): string {
  // Provider response bodies can include addresses or request details.
  const message = error instanceof Error ? error.message : String(error ?? "Announcement delivery failed");
  const provider = message.match(/Resend rejected the email \(HTTP \d+\)/);
  if (provider) return provider[0];
  return message.replace(/https?:\/\/\S+/gi, "[URL]")
    .replace(/[^\s<>]+@[^\s<>]+/g, "[email]")
    .replace(/(?:bearer\s+|(?:sk|re)_(?:live_|test_)?)[A-Za-z0-9_.-]+/gi, "[redacted]")
    .slice(0, 500);
}

// Keep one dispatch loop per process: each delivery holds a lock connection
// while its independently committed marker uses another pool connection.
let dispatchInFlight = false;
export async function deliverCourseAnnouncements(
  options: Parameters<typeof dispatchCourseAnnouncements>[0] = {},
) {
  if (dispatchInFlight) return { sent: 0, suppressed: 0, failed: 0 };
  dispatchInFlight = true;
  try {
    return await dispatchCourseAnnouncements(options);
  } finally {
    dispatchInFlight = false;
  }
}

async function dispatchCourseAnnouncements(
  options: {
    loadRecipient?: typeof loadCourseAnnouncementRecipient;
    notify?: Notify;
    onlyCourseIds?: number[];
    onlyUserIds?: string[];
    batchLimit?: number;
    onlyFailed?: boolean;
  } = {},
) {
  const loadRecipient = options.loadRecipient ?? loadCourseAnnouncementRecipient;
  const notify = options.notify ?? notifyCourseAnnouncement;
  const due = await db.select({ courseId: deliveries.courseId, userId: deliveries.userId })
    .from(deliveries)
    .innerJoin(learningContentTable, eq(deliveries.courseId, learningContentTable.id))
    .where(and(
      isNull(deliveries.sentAt), isNull(deliveries.suppressedAt),
      eq(learningContentTable.status, "published"),
      safeAnnouncementRetrySql(),
      options.onlyFailed ? isNotNull(deliveries.lastError) : undefined,
      options.onlyCourseIds?.length ? inArray(deliveries.courseId, options.onlyCourseIds) : undefined,
      options.onlyUserIds?.length ? inArray(deliveries.userId, options.onlyUserIds) : undefined,
    ))
    .orderBy(sql`${deliveries.attemptedAt} is null desc`, asc(deliveries.attemptedAt))
    .limit(options.batchLimit ?? 50);
  const summary = { sent: 0, suppressed: 0, failed: 0 };
  for (const row of due) {
    const key = and(eq(deliveries.courseId, row.courseId), eq(deliveries.userId, row.userId));
    // All workers use the same advisory lock. Persist dispatch intent on a
    // separate connection BEFORE sending so a crash/rollback cannot erase it.
    // The lock connection also holds course/account share locks during dispatch.
    await db.transaction(async (tx) => {
      const lock = await tx.execute(sql`select pg_try_advisory_xact_lock(${row.courseId}, hashtext(${row.userId})) as acquired`);
      if (!lock.rows[0]?.acquired) return;
      const [delivery] = await tx.select().from(deliveries).where(key);
      if (!delivery || delivery.sentAt || delivery.suppressedAt
        || !isSafeAnnouncementRetry(delivery)
        || (options.onlyFailed && !delivery.lastError)) return;
      // Lock the course against unpublishing/deleting during delivery.
      const [course] = await tx.select().from(learningContentTable)
        .where(eq(learningContentTable.id, row.courseId)).for("share");
      if (!course || course.status !== "published") return;
      const [account] = await tx.select().from(usersTable).where(eq(usersTable.id, row.userId)).for("share");
      const [event] = await tx.select().from(announcements).where(eq(announcements.courseId, row.courseId));
      if (!event) return;
      try {
        if (!account || account.disabledAt) {
          await db.update(deliveries).set({ suppressedAt: new Date(), attemptedAt: new Date(), lastError: null }).where(key);
          summary.suppressed++;
          return;
        }
        const clerkUser = await loadRecipient(row.userId);
        if (clerkUser.banned || clerkUser.locked || !courseUpdatesEnabled(clerkUser.unsafeMetadata)) {
          await db.update(deliveries).set({ suppressedAt: new Date(), attemptedAt: new Date(), lastError: null }).where(key);
          summary.suppressed++;
          return;
        }
        const email = getVerifiedPrimaryEmail(clerkUser);
        if (!email) throw new Error("No verified email for course announcement recipient");
        // If an address changed after an ambiguous attempt, do not retry to the old address.
        if (delivery.recipientEmail && delivery.recipientEmail !== email) {
          await db.update(deliveries).set({ suppressedAt: new Date(), attemptedAt: new Date(), lastError: null }).where(key);
          summary.suppressed++;
          return;
        }
        // Validate default email configuration before marking an uncertain send.
        if (!options.notify) courseAnnouncementEmail(event);
        if (!isSafeAnnouncementRetry(delivery)) return;
        await db.update(deliveries).set({
          recipientEmail: email, attemptedAt: new Date(),
          firstSendAttemptAt: delivery.firstSendAttemptAt ?? new Date(),
          lastError: "Delivery outcome uncertain; retry only within the provider idempotency window",
        }).where(key);
        await notify(event, email, row.userId);
        await db.update(deliveries).set({ sentAt: new Date(), lastError: null }).where(key);
        summary.sent++;
      } catch (error) {
        await db.update(deliveries).set({
          attemptedAt: new Date(),
          lastError: announcementErrorMessage(error),
        }).where(and(key, isNull(deliveries.sentAt), isNull(deliveries.suppressedAt)));
        summary.failed++;
        logger.warn({ courseId: row.courseId, userId: row.userId }, "Course announcement failed; queued for retry");
      }
    });
  }
  return summary;
}

export function startCourseAnnouncementScheduler(): () => void {
  // Do not send bulk announcements while editing/testing in the workspace.
  if (process.env.NODE_ENV !== "production") return () => {};
  let inFlight = false;
  const tick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const summary = await deliverCourseAnnouncements();
      if (summary.sent || summary.failed || summary.suppressed) logger.info({ summary }, "Processed course announcements");
    } catch (error) {
      logger.error({ err: error }, "Course announcement delivery tick failed");
    } finally { inFlight = false; }
  };
  const interval = setInterval(() => { void tick(); }, 60_000);
  const initial = setTimeout(() => { void tick(); }, 15_000);
  interval.unref();
  initial.unref();
  return () => { clearInterval(interval); clearTimeout(initial); };
}