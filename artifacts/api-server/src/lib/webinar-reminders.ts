import { clerkClient } from "@clerk/express";
import {
  db,
  usersTable,
  webinarReservationsTable,
  workshopsTable,
} from "@workspace/db";
import { and, asc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";

import { logger } from "./logger";
import { sendEmail } from "./email";
import { m } from "./i18n";

const DEFAULT_REMINDER_INTERVAL_MINUTES = 5;
const REMINDER_LEAD_TIME_MS = 24 * 60 * 60_000;
const REMINDER_BATCH_LIMIT = 100;

function positiveMinutesFromEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function reminderIntervalMs(): number {
  return (
    positiveMinutesFromEnv(
      process.env.WEBINAR_REMINDER_INTERVAL_MINUTES,
      DEFAULT_REMINDER_INTERVAL_MINUTES,
    ) * 60_000
  );
}

function absoluteUrl(path: string): string {
  const base = process.env.LEARNING_PASS_PUBLIC_URL;
  if (!base) return path;
  try {
    return new URL(path, base).toString();
  } catch {
    return path;
  }
}

export function workshopUpdatesEnabled(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return true;
  const preferences = (metadata as Record<string, unknown>).notificationPreferences;
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
    return true;
  }
  const enabled = (preferences as Record<string, unknown>).workshopUpdates;
  return enabled !== false;
}

type ReminderRow = {
  id: string;
  webinarId: string;
  userId: string;
  clerkUserId: string | null;
  email: string | null;
  title: string;
  slug: string;
  scheduledAt: Date;
};

async function notifyWebinarReminder(row: ReminderRow): Promise<"sent" | "suppressed"> {
  if (!row.email) {
    throw new Error(`Cannot notify webinar reservation ${row.id}: no verified email on file`);
  }
  const clerkId = row.clerkUserId ?? row.userId;
  let clerkUser;
  try {
    clerkUser = await clerkClient.users.getUser(clerkId);
  } catch (error) {
    throw new Error(`Cannot read notification preferences for webinar reservation ${row.id}: ${String(error)}`);
  }
  if (!workshopUpdatesEnabled(clerkUser.unsafeMetadata)) return "suppressed";

  const webinarUrl = absoluteUrl(`/webinars/${row.slug}`);
  await sendEmail({
    to: row.email,
    subject: m("email.webinarReminder.subject", { title: row.title }),
    html:
      `<p>${m("email.webinarReminder.body", { title: row.title })}</p>` +
      `<p><a href="${webinarUrl}">${m("email.webinarReminder.cta")}</a></p>` +
      `<p style="color:#666;font-size:12px">${m("email.webinarReminder.schedule", { when: row.scheduledAt.toISOString() })}</p>`,
    // Resend retains an idempotency key, so a process crash after the provider
    // accepted the email but before our transaction commits cannot duplicate
    // this reminder. A rescheduled occurrence gets a new key.
    idempotencyKey: `webinar-reminder-${row.id}-${row.scheduledAt.toISOString()}`,
  });
  return "sent";
}

export type WebinarReminderDeliverySummary = {
  attempted: number;
  delivered: number;
  suppressed: number;
  failed: number;
};

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function lockWebinarReminderReservation(
  tx: DatabaseTransaction,
  webinarId: string,
  userId: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`webinar-reminder:${webinarId}:${userId}`}))`,
  );
}

export async function lockAllWebinarReminderReservations(
  tx: DatabaseTransaction,
  webinarId: string,
): Promise<void> {
  const reservations = await tx
    .select({ userId: webinarReservationsTable.userId })
    .from(webinarReservationsTable)
    .where(eq(webinarReservationsTable.webinarId, webinarId))
    .orderBy(asc(webinarReservationsTable.userId));
  for (const reservation of reservations) {
    await lockWebinarReminderReservation(tx, webinarId, reservation.userId);
  }
}

/**
 * Finds reservations whose published webinar starts within the next 24 hours.
 * The reservation row is the durable outbox: a failed send remains eligible
 * on the next pass, while sent and preference-suppressed rows are resolved.
 */
export async function deliverDueWebinarReminders(
  notify: (row: ReminderRow) => Promise<"sent" | "suppressed"> = notifyWebinarReminder,
  batchLimit = REMINDER_BATCH_LIMIT,
  onlyReservationIds?: string[],
): Promise<WebinarReminderDeliverySummary> {
  const now = new Date();
  const dueBefore = new Date(now.getTime() + REMINDER_LEAD_TIME_MS);
  const due = await db
    .select({
      id: webinarReservationsTable.id,
      webinarId: webinarReservationsTable.webinarId,
      userId: webinarReservationsTable.userId,
      reminderAttemptedAt: webinarReservationsTable.reminderAttemptedAt,
      scheduledAt: workshopsTable.scheduledAt,
    })
    .from(webinarReservationsTable)
    .innerJoin(workshopsTable, eq(webinarReservationsTable.webinarId, workshopsTable.id))
    .innerJoin(usersTable, eq(webinarReservationsTable.userId, usersTable.id))
    .where(
      and(
        eq(workshopsTable.eventType, "webinar"),
        eq(workshopsTable.status, "published"),
        sql`${workshopsTable.availability} <> 'closed'`,
        isNull(webinarReservationsTable.reminderSentAt),
        isNull(webinarReservationsTable.reminderSuppressedAt),
        gt(workshopsTable.scheduledAt, now),
        lte(workshopsTable.scheduledAt, dueBefore),
        onlyReservationIds?.length
          ? inArray(webinarReservationsTable.id, onlyReservationIds)
          : undefined,
      ),
    )
    .orderBy(
      sql`${webinarReservationsTable.reminderAttemptedAt} is null desc`,
      asc(webinarReservationsTable.reminderAttemptedAt),
      asc(workshopsTable.scheduledAt),
    )
    .limit(batchLimit);

  const summary: WebinarReminderDeliverySummary = {
    attempted: 0,
    delivered: 0,
    suppressed: 0,
    failed: 0,
  };
  for (const row of due) {
    try {
      const result = await db.transaction(async (tx) => {
        // Cancellation takes the same transaction-scoped advisory lock. If it
        // wins first, the re-read below sees no row and sends nothing. If this
        // worker wins first, the email completes before cancellation commits.
        await lockWebinarReminderReservation(tx, row.webinarId, row.userId);
        const [current] = await tx
          .select({
            id: webinarReservationsTable.id,
            webinarId: webinarReservationsTable.webinarId,
            userId: webinarReservationsTable.userId,
            clerkUserId: webinarReservationsTable.clerkUserId,
            email: usersTable.email,
            title: workshopsTable.title,
            slug: workshopsTable.slug,
            scheduledAt: workshopsTable.scheduledAt,
          })
          .from(webinarReservationsTable)
          .innerJoin(workshopsTable, eq(webinarReservationsTable.webinarId, workshopsTable.id))
          .innerJoin(usersTable, eq(webinarReservationsTable.userId, usersTable.id))
          .where(
            and(
              eq(webinarReservationsTable.id, row.id),
              eq(workshopsTable.eventType, "webinar"),
              eq(workshopsTable.status, "published"),
              sql`${workshopsTable.availability} <> 'closed'`,
              isNull(webinarReservationsTable.reminderSentAt),
              isNull(webinarReservationsTable.reminderSuppressedAt),
              gt(workshopsTable.scheduledAt, now),
              lte(workshopsTable.scheduledAt, dueBefore),
            ),
          )
          .limit(1);
        if (!current?.scheduledAt) return "skipped" as const;

        const attemptedAt = new Date();
        const delivery = await notify(current as ReminderRow);
        await tx
          .update(webinarReservationsTable)
          .set(
            delivery === "suppressed"
              ? { reminderSuppressedAt: attemptedAt, reminderAttemptedAt: attemptedAt }
              : { reminderSentAt: attemptedAt, reminderAttemptedAt: attemptedAt },
          )
          .where(
            and(
              eq(webinarReservationsTable.id, current.id),
              isNull(webinarReservationsTable.reminderSentAt),
              isNull(webinarReservationsTable.reminderSuppressedAt),
            ),
          );
        return delivery;
      });
      if (result === "skipped") continue;
      summary.attempted += 1;
      if (result === "suppressed") summary.suppressed += 1;
      else summary.delivered += 1;
    } catch (error) {
      summary.attempted += 1;
      summary.failed += 1;
      logger.warn(
        { err: error, reservationId: row.id },
        "Failed to deliver a webinar reminder; will retry next tick",
      );
      await db
        .update(webinarReservationsTable)
        .set({ reminderAttemptedAt: new Date() })
        .where(eq(webinarReservationsTable.id, row.id));
    }
  }
  return summary;
}

let reminderSchedulerInFlight = false;

function runReminderTick(): void {
  if (reminderSchedulerInFlight) return;
  reminderSchedulerInFlight = true;
  deliverDueWebinarReminders()
    .then((summary) => {
      if (summary.attempted > 0) {
        logger.info({ summary }, "Processed webinar reminder notifications");
      }
    })
    .catch((error) => {
      logger.error({ err: error }, "Webinar reminder run failed");
    })
    .finally(() => {
      reminderSchedulerInFlight = false;
    });
}

export function startWebinarReminderScheduler(): () => void {
  const intervalMs = reminderIntervalMs();
  const interval = setInterval(runReminderTick, intervalMs);
  interval.unref?.();
  const initialTimer = setTimeout(runReminderTick, Math.min(intervalMs, 30_000));
  initialTimer.unref?.();
  return () => {
    clearInterval(interval);
    clearTimeout(initialTimer);
  };
}