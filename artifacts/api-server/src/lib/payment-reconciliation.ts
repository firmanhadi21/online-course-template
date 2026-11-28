import { db, learningPassPaymentsTable, workshopPaymentsTable } from "@workspace/db";
import { and, asc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";

import { logger } from "./logger";
import { reconcileLearningPassCheckoutFailure } from "./learning-pass-payments";
import { getMidtransPaymentStatus, type MidtransStatus } from "./midtrans";
import {
  notifyLearningPassPaymentSettled,
  notifyWorkshopPaymentAdmin,
  notifyWorkshopPaymentSettled,
} from "./payment-notifications";
import { reconcileWorkshopCheckoutFailure } from "./workshop-payments";

/**
 * Safety net for payments that never received (or will never receive) a
 * Midtrans webhook notification and whose buyer never reopened the payment
 * page to trigger the on-visit reconciliation in routes/payments.ts. A
 * periodic sweep finds orders stuck in "creating"/"pending" past a
 * reasonable age and reconciles each one against Midtrans's live status
 * using the exact same verified-status helpers the webhook and on-visit
 * paths use, so a settled payment still grants access and a failed/expired
 * one still frees up the buyer to retry.
 */

const DEFAULT_STALE_AFTER_MINUTES = 15;
const DEFAULT_RECONCILE_INTERVAL_MINUTES = 5;
// Each sweep orders oldest-first so the longest-stuck orders get priority.
// A row that keeps failing (provider errors) never has its createdAt bumped,
// so if more than this many orders were ever stuck at once, the same broken
// rows would keep filling the batch and starve newer ones. Log loudly if a
// batch is ever fully saturated so that condition is visible instead of
// silently ignored.
const RECONCILE_BATCH_LIMIT = 100;

function positiveMinutesFromEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function staleAfterMs(): number {
  return (
    positiveMinutesFromEnv(
      process.env.PAYMENT_RECONCILE_STALE_MINUTES,
      DEFAULT_STALE_AFTER_MINUTES,
    ) * 60_000
  );
}

function reconcileIntervalMs(): number {
  return (
    positiveMinutesFromEnv(
      process.env.PAYMENT_RECONCILE_INTERVAL_MINUTES,
      DEFAULT_RECONCILE_INTERVAL_MINUTES,
    ) * 60_000
  );
}

export type StaleReconciliationSummary = {
  checked: number;
  reconciled: number;
  notCreated: number;
  unknown: number;
};

function emptySummary(): StaleReconciliationSummary {
  return { checked: 0, reconciled: 0, notCreated: 0, unknown: 0 };
}

export async function reconcileStaleLearningPassPayments(
  cutoff: Date,
  getProviderStatus: (orderId: string) => Promise<MidtransStatus | null>,
): Promise<StaleReconciliationSummary> {
  const stale = await db
    .select({ orderId: learningPassPaymentsTable.orderId })
    .from(learningPassPaymentsTable)
    .where(
      and(
        sql`${learningPassPaymentsTable.status} in ('creating', 'pending')`,
        lt(learningPassPaymentsTable.createdAt, cutoff),
      ),
    )
    .orderBy(asc(learningPassPaymentsTable.createdAt))
    .limit(RECONCILE_BATCH_LIMIT);

  const summary = emptySummary();
  for (const { orderId } of stale) {
    summary.checked += 1;
    // markNotificationDue records, in the very same update as the "paid"
    // transition, that this buyer is only finding out because the sweep
    // caught it -- so the fact survives even if delivery below never runs
    // (process crash, deploy) and gets picked up by the next tick instead.
    const outcome = await reconcileLearningPassCheckoutFailure(orderId, getProviderStatus, {
      markNotificationDue: true,
    });
    if (outcome === "reconciled") summary.reconciled += 1;
    else if (outcome === "not-created") summary.notCreated += 1;
    else {
      summary.unknown += 1;
      logger.warn({ orderId }, "Stale Learning Pass payment remains unreconciled");
    }
  }
  if (summary.checked === RECONCILE_BATCH_LIMIT) {
    logger.warn(
      { limit: RECONCILE_BATCH_LIMIT },
      "Stale Learning Pass reconciliation batch was fully saturated; older stuck payments may be starving newer ones",
    );
  }
  return summary;
}

export async function reconcileStaleWorkshopPayments(
  cutoff: Date,
  getProviderStatus: (orderId: string) => Promise<MidtransStatus | null>,
): Promise<StaleReconciliationSummary> {
  const stale = await db
    .select({ orderId: workshopPaymentsTable.orderId })
    .from(workshopPaymentsTable)
    .where(
      and(
        sql`${workshopPaymentsTable.status} in ('creating', 'pending')`,
        lt(workshopPaymentsTable.createdAt, cutoff),
      ),
    )
    .orderBy(asc(workshopPaymentsTable.createdAt))
    .limit(RECONCILE_BATCH_LIMIT);

  const summary = emptySummary();
  for (const { orderId } of stale) {
    summary.checked += 1;
    const outcome = await reconcileWorkshopCheckoutFailure(orderId, getProviderStatus, {
      markNotificationDue: true,
    });
    if (outcome === "reconciled") summary.reconciled += 1;
    else if (outcome === "not-created") summary.notCreated += 1;
    else {
      summary.unknown += 1;
      logger.warn({ orderId }, "Stale workshop payment remains unreconciled");
    }
  }
  if (summary.checked === RECONCILE_BATCH_LIMIT) {
    logger.warn(
      { limit: RECONCILE_BATCH_LIMIT },
      "Stale workshop reconciliation batch was fully saturated; older stuck payments may be starving newer ones",
    );
  }
  return summary;
}

const NOTIFICATION_DELIVERY_BATCH_LIMIT = 100;

export type NotificationDeliverySummary = {
  attempted: number;
  delivered: number;
  failed: number;
};

function emptyDeliverySummary(): NotificationDeliverySummary {
  return { attempted: 0, delivered: 0, failed: 0 };
}

/**
 * Delivers (or retries) the buyer email for every workshop payment that owes
 * a notification. Each row is a durable outbox entry: a delivery attempt
 * only clears it (sets notifiedAt) after the send itself succeeds, via an
 * update guarded by `notifiedAt is null` so a slow concurrent tick can never
 * record two successful sends for the same row. A failed attempt leaves the
 * row exactly as it was, so the next tick retries it automatically.
 */
export async function deliverDueLearningPassNotifications(
  notifyPaid: (orderId: string) => Promise<void> = notifyLearningPassPaymentSettled,
  batchLimit: number = NOTIFICATION_DELIVERY_BATCH_LIMIT,
): Promise<NotificationDeliverySummary> {
  const due = await db
    .select({ orderId: learningPassPaymentsTable.orderId })
    .from(learningPassPaymentsTable)
    .where(
      and(
        isNotNull(learningPassPaymentsTable.notificationDueAt),
        isNull(learningPassPaymentsTable.notifiedAt),
      ),
    )
    // Never-attempted rows first, then least-recently-attempted -- so a row
    // that keeps failing gets pushed to the back of the queue instead of
    // permanently occupying every batch and starving newer notifications.
    .orderBy(
      sql`${learningPassPaymentsTable.notificationAttemptedAt} is null desc`,
      asc(learningPassPaymentsTable.notificationAttemptedAt),
      asc(learningPassPaymentsTable.notificationDueAt),
    )
    .limit(batchLimit);

  const summary = emptyDeliverySummary();
  for (const { orderId } of due) {
    summary.attempted += 1;
    try {
      await notifyPaid(orderId);
    } catch (error) {
      summary.failed += 1;
      logger.warn(
        { err: error, orderId },
        "Failed to deliver a Learning Pass payment notification; will retry next tick",
      );
      await db
        .update(learningPassPaymentsTable)
        .set({ notificationAttemptedAt: new Date() })
        .where(eq(learningPassPaymentsTable.orderId, orderId));
      continue;
    }
    await db
      .update(learningPassPaymentsTable)
      .set({ notifiedAt: new Date(), notificationAttemptedAt: new Date() })
      .where(
        and(
          eq(learningPassPaymentsTable.orderId, orderId),
          isNull(learningPassPaymentsTable.notifiedAt),
        ),
      );
    summary.delivered += 1;
  }
  return summary;
}

export async function deliverDueWorkshopNotifications(
  notifyPaid: (orderId: string) => Promise<void> = notifyWorkshopPaymentSettled,
  batchLimit: number = NOTIFICATION_DELIVERY_BATCH_LIMIT,
): Promise<NotificationDeliverySummary> {
  const due = await db
    .select({ orderId: workshopPaymentsTable.orderId })
    .from(workshopPaymentsTable)
    .where(
      and(
        isNotNull(workshopPaymentsTable.notificationDueAt),
        isNull(workshopPaymentsTable.notifiedAt),
      ),
    )
    .orderBy(
      sql`${workshopPaymentsTable.notificationAttemptedAt} is null desc`,
      asc(workshopPaymentsTable.notificationAttemptedAt),
      asc(workshopPaymentsTable.notificationDueAt),
    )
    .limit(batchLimit);

  const summary = emptyDeliverySummary();
  for (const { orderId } of due) {
    summary.attempted += 1;
    try {
      await notifyPaid(orderId);
    } catch (error) {
      summary.failed += 1;
      logger.warn(
        { err: error, orderId },
        "Failed to deliver a workshop payment notification; will retry next tick",
      );
      await db
        .update(workshopPaymentsTable)
        .set({ notificationAttemptedAt: new Date() })
        .where(eq(workshopPaymentsTable.orderId, orderId));
      continue;
    }
    await db
      .update(workshopPaymentsTable)
      .set({ notifiedAt: new Date(), notificationAttemptedAt: new Date() })
      .where(
        and(eq(workshopPaymentsTable.orderId, orderId), isNull(workshopPaymentsTable.notifiedAt)),
      );
    summary.delivered += 1;
  }
  return summary;
}

export async function deliverDueWorkshopAdminNotifications(
  notifyPaid: (orderId: string) => Promise<void> = notifyWorkshopPaymentAdmin,
  batchLimit: number = NOTIFICATION_DELIVERY_BATCH_LIMIT,
): Promise<NotificationDeliverySummary> {
  const due = await db
    .select({ orderId: workshopPaymentsTable.orderId })
    .from(workshopPaymentsTable)
    .where(
      and(
        isNotNull(workshopPaymentsTable.adminNotificationDueAt),
        isNull(workshopPaymentsTable.adminNotifiedAt),
      ),
    )
    .orderBy(
      sql`${workshopPaymentsTable.adminNotificationAttemptedAt} is null desc`,
      asc(workshopPaymentsTable.adminNotificationAttemptedAt),
      asc(workshopPaymentsTable.adminNotificationDueAt),
    )
    .limit(batchLimit);

  const summary = emptyDeliverySummary();
  for (const { orderId } of due) {
    summary.attempted += 1;
    try {
      await notifyPaid(orderId);
    } catch (error) {
      summary.failed += 1;
      logger.warn(
        { err: error, orderId },
        "Failed to deliver a workshop admin payment notification; will retry next tick",
      );
      await db
        .update(workshopPaymentsTable)
        .set({ adminNotificationAttemptedAt: new Date() })
        .where(eq(workshopPaymentsTable.orderId, orderId));
      continue;
    }
    await db
      .update(workshopPaymentsTable)
      .set({ adminNotifiedAt: new Date(), adminNotificationAttemptedAt: new Date() })
      .where(
        and(
          eq(workshopPaymentsTable.orderId, orderId),
          isNull(workshopPaymentsTable.adminNotifiedAt),
        ),
      );
    summary.delivered += 1;
  }
  return summary;
}

export type StalePaymentReconciliationResult = {
  learningPass: StaleReconciliationSummary;
  workshop: StaleReconciliationSummary;
  learningPassNotifications: NotificationDeliverySummary;
  workshopNotifications: NotificationDeliverySummary;
  workshopAdminNotifications: NotificationDeliverySummary;
};

export async function runStalePaymentReconciliation(
  getProviderStatus: (
    orderId: string,
  ) => Promise<MidtransStatus | null> = getMidtransPaymentStatus,
  notifyLearningPassPaid: (orderId: string) => Promise<void> = notifyLearningPassPaymentSettled,
  notifyWorkshopPaid: (orderId: string) => Promise<void> = notifyWorkshopPaymentSettled,
): Promise<StalePaymentReconciliationResult> {
  const cutoff = new Date(Date.now() - staleAfterMs());
  const [learningPass, workshop] = await Promise.all([
    reconcileStaleLearningPassPayments(cutoff, getProviderStatus),
    reconcileStaleWorkshopPayments(cutoff, getProviderStatus),
  ]);

  // Runs every tick regardless of what the sweep above just found, so a
  // notification that failed to send on a previous tick (Resend outage,
  // misconfiguration, etc.) keeps getting retried until it succeeds.
  const [learningPassNotifications, workshopNotifications, workshopAdminNotifications] =
    await Promise.all([
    deliverDueLearningPassNotifications(notifyLearningPassPaid),
    deliverDueWorkshopNotifications(notifyWorkshopPaid),
    deliverDueWorkshopAdminNotifications(),
  ]);

  if (learningPass.checked > 0 || workshop.checked > 0) {
    logger.info(
      { learningPass, workshop, cutoff: cutoff.toISOString() },
      "Reconciled stale Midtrans payments",
    );
  }
  if (
    learningPassNotifications.attempted > 0 ||
    workshopNotifications.attempted > 0 ||
    workshopAdminNotifications.attempted > 0
  ) {
    logger.info(
      { learningPassNotifications, workshopNotifications, workshopAdminNotifications },
      "Delivered payment notifications",
    );
  }

  return {
    learningPass,
    workshop,
    learningPassNotifications,
    workshopNotifications,
    workshopAdminNotifications,
  };
}

let reconciliationInFlight = false;

function runReconciliationTick(): void {
  if (reconciliationInFlight) return;
  reconciliationInFlight = true;
  runStalePaymentReconciliation()
    .catch((error) => {
      logger.error({ err: error }, "Stale payment reconciliation run failed");
    })
    .finally(() => {
      reconciliationInFlight = false;
    });
}

/**
 * Starts the periodic sweep and returns a function that stops it. Safe to
 * call once from the server entrypoint; each tick is a no-op re-entry guard
 * away from overlapping a still-running previous sweep.
 */
export function startStalePaymentReconciliationScheduler(): () => void {
  const intervalMs = reconcileIntervalMs();
  const interval = setInterval(runReconciliationTick, intervalMs);
  interval.unref?.();
  // Run an initial sweep shortly after startup instead of waiting a full
  // interval for the first pass.
  const initialDelayMs = Math.min(intervalMs, 30_000);
  const initialTimer = setTimeout(runReconciliationTick, initialDelayMs);
  initialTimer.unref?.();

  return () => {
    clearInterval(interval);
    clearTimeout(initialTimer);
  };
}
