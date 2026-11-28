import {
  db,
  learningPassPaymentsTable,
  lifetimeEntitlementsTable,
} from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";

import {
  createLearningPassOrderId,
  isExpectedPaymentAmount,
  LEARNING_PASS_CURRENCY,
  quoteLearningPass,
  type LearningPassQuote,
  type MidtransStatus,
  paymentStateFromMidtrans,
} from "./midtrans";

export type LearningPassCheckoutReservation =
  | { kind: "active" }
  | { kind: "pending"; orderId: string }
  | { kind: "created"; orderId: string; amount: number; discountAmount: number };

export async function reserveLearningPassCheckout(
  userId: string,
  quote: LearningPassQuote = quoteLearningPass()!,
): Promise<LearningPassCheckoutReservation> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const [entitlement] = await tx
      .select({ id: lifetimeEntitlementsTable.id })
      .from(lifetimeEntitlementsTable)
      .where(
        and(
          eq(lifetimeEntitlementsTable.userId, userId),
          eq(lifetimeEntitlementsTable.status, "active"),
        ),
      )
      .limit(1);
    if (entitlement) return { kind: "active" as const };

    const [pendingPayment] = await tx
      .select({ orderId: learningPassPaymentsTable.orderId })
      .from(learningPassPaymentsTable)
      .where(
        and(
          eq(learningPassPaymentsTable.userId, userId),
          sql`${learningPassPaymentsTable.status} in ('creating', 'pending')`,
        ),
      )
      .limit(1);
    if (pendingPayment) {
      return { kind: "pending" as const, orderId: pendingPayment.orderId };
    }

    const orderId = createLearningPassOrderId();
    const [payment] = await tx.insert(learningPassPaymentsTable).values({
      orderId,
      userId,
      amount: quote.amount,
      promoCode: quote.promoCode,
      discountAmount: quote.discountAmount,
      currency: LEARNING_PASS_CURRENCY,
      status: "creating",
    }).returning({
      amount: learningPassPaymentsTable.amount,
      discountAmount: learningPassPaymentsTable.discountAmount,
    });
    return {
      kind: "created" as const,
      orderId,
      amount: payment.amount,
      discountAmount: payment.discountAmount,
    };
  });
}

export async function markLearningPassCheckoutCreated(orderId: string): Promise<void> {
  await db
    .update(learningPassPaymentsTable)
    .set({ status: "pending", providerStatus: "checkout_created" })
    .where(
      and(
        eq(learningPassPaymentsTable.orderId, orderId),
        eq(learningPassPaymentsTable.status, "creating"),
      ),
    );
}

export async function applyVerifiedMidtransStatus(
  orderId: string,
  providerStatus: MidtransStatus,
  options: { markNotificationDue?: boolean } = {},
): Promise<boolean> {
  if (providerStatus.order_id !== orderId || !providerStatus.transaction_status) {
    return false;
  }

  const nextStatus = paymentStateFromMidtrans({
    transactionStatus: providerStatus.transaction_status,
    fraudStatus: providerStatus.fraud_status,
  });

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${orderId}))`);
    const [payment] = await tx
      .select()
      .from(learningPassPaymentsTable)
      .where(eq(learningPassPaymentsTable.orderId, orderId))
      .limit(1);

    if (!payment) return false;
    if (!isExpectedPaymentAmount(providerStatus.gross_amount ?? "", payment.amount)) {
      return false;
    }
    const terminalFailureStatuses = [
      "deny",
      "cancel",
      "expire",
      "failure",
      "refund",
      "partial_refund",
      "chargeback",
      "partial_chargeback",
    ];
    if (
      payment.status === "failed" &&
      terminalFailureStatuses.includes(payment.providerStatus ?? "") &&
      nextStatus !== "failed"
    ) {
      return true;
    }

    const status =
      payment.status === "paid" && nextStatus === "pending" ? "paid" : nextStatus;
    // Only a transition into "paid" caused by this call (the row wasn't
    // already paid) ever needs a buyer notification, and only when the
    // caller is the background sweep. Recording this in the same update as
    // the status flip keeps the "a notification is owed" fact durable even
    // if the process crashes before the email is actually sent.
    const notificationDue =
      options.markNotificationDue === true && status === "paid" && payment.status !== "paid";
    await tx
      .update(learningPassPaymentsTable)
      .set({
        status,
        providerStatus: providerStatus.transaction_status,
        providerTransactionId: providerStatus.transaction_id ?? null,
        ...(notificationDue ? { notificationDueAt: new Date() } : {}),
      })
      .where(eq(learningPassPaymentsTable.id, payment.id));

    if (status === "paid") {
      const [existingEntitlement] = await tx
        .select()
        .from(lifetimeEntitlementsTable)
        .where(eq(lifetimeEntitlementsTable.userId, payment.userId))
        .limit(1);
      if (
        existingEntitlement?.status === "active" &&
        existingEntitlement.provider === "admin_grant"
      ) {
        return true;
      }
      await tx
        .insert(lifetimeEntitlementsTable)
        .values({
          userId: payment.userId,
          status: "active",
          provider: "midtrans",
          providerReference: payment.orderId,
          activatedAt: new Date(),
          revokedAt: null,
        })
        .onConflictDoUpdate({
          target: lifetimeEntitlementsTable.userId,
          setWhere: sql`${lifetimeEntitlementsTable.status} <> 'active' or coalesce(${lifetimeEntitlementsTable.provider}, '') <> 'admin_grant'`,
          set: {
            status: "active",
            provider: "midtrans",
            providerReference: payment.orderId,
            activatedAt: new Date(),
            revokedAt: null,
            updatedAt: new Date(),
          },
        });
    } else if (status === "failed") {
      await tx
        .update(lifetimeEntitlementsTable)
        .set({ status: "revoked", revokedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(lifetimeEntitlementsTable.userId, payment.userId),
            eq(lifetimeEntitlementsTable.provider, "midtrans"),
            eq(lifetimeEntitlementsTable.providerReference, payment.orderId),
            eq(lifetimeEntitlementsTable.status, "active"),
          ),
        );
    }

    return true;
  });
}

export async function markCreatingOrderNotCreated(orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${orderId}))`);
    await tx
      .update(learningPassPaymentsTable)
      .set({ status: "failed", providerStatus: "checkout_not_created" })
      .where(
        and(
          eq(learningPassPaymentsTable.orderId, orderId),
          eq(learningPassPaymentsTable.status, "creating"),
        ),
      );
  });
}

export async function reconcileLearningPassCheckoutFailure(
  orderId: string,
  getProviderStatus: (orderId: string) => Promise<MidtransStatus | null>,
  options: { markNotificationDue?: boolean } = {},
): Promise<"reconciled" | "not-created" | "unknown"> {
  try {
    const providerStatus = await getProviderStatus(orderId);
    if (providerStatus) {
      await applyVerifiedMidtransStatus(orderId, providerStatus, options);
      return "reconciled";
    }
    await markCreatingOrderNotCreated(orderId);
    return "not-created";
  } catch {
    return "unknown";
  }
}