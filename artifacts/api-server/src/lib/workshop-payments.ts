import {
  db,
  workshopPaymentsTable,
  workshopsTable,
  type Workshop,
} from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";

import {
  createWorkshopOrderId,
  paymentStateFromMidtrans,
  type MidtransStatus,
} from "./midtrans";
import { site } from "@workspace/site-config";
import { normalizeLiveEventType } from "./live-events";

export const LEARNING_PASS_WORKSHOP_DISCOUNT_PERCENT = site.learningPass.workshopDiscountPercent;

export type WorkshopPrice = {
  standardAmount: number;
  discountAmount: number;
  amount: number;
};

export type WorkshopPricingType = "free" | "paid";

export function normalizeWorkshopPricingType(value: string): WorkshopPricingType {
  return value === "paid" || value === "exclusive" ? "paid" : "free";
}

export function isPaidWorkshop(
  workshop: Pick<Workshop, "eventType" | "pricingType" | "price">,
): boolean {
  return (
    normalizeLiveEventType(workshop.eventType) === "workshop" &&
    normalizeWorkshopPricingType(workshop.pricingType) === "paid" &&
    workshop.price > 0
  );
}

export function calculateWorkshopPrice(input: {
  standardAmount: number;
  pricingType: string;
  hasLearningPass: boolean;
}): WorkshopPrice {
  if (!Number.isSafeInteger(input.standardAmount) || input.standardAmount < 0) {
    throw new Error("Workshop price must be a non-negative integer");
  }
  const eligible =
    normalizeWorkshopPricingType(input.pricingType) === "paid" &&
    input.standardAmount > 0 &&
    input.hasLearningPass;
  const discountAmount = eligible
    ? Math.floor((input.standardAmount * LEARNING_PASS_WORKSHOP_DISCOUNT_PERCENT) / 100)
    : 0;
  return {
    standardAmount: input.standardAmount,
    discountAmount,
    amount: input.standardAmount - discountAmount,
  };
}

export type WorkshopCheckoutReservation =
  | { kind: "purchased" }
  | { kind: "pending"; orderId: string }
  | { kind: "created"; orderId: string; price: WorkshopPrice };

export async function reserveWorkshopCheckout(input: {
  userId: string;
  workshop: Workshop;
  hasLearningPass: boolean;
}): Promise<WorkshopCheckoutReservation> {
  const price = calculateWorkshopPrice({
    standardAmount: input.workshop.price,
    pricingType: input.workshop.pricingType,
    hasLearningPass: input.hasLearningPass,
  });

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`${input.userId}:${input.workshop.id}`}))`,
    );
    const [paid] = await tx
      .select({ id: workshopPaymentsTable.id })
      .from(workshopPaymentsTable)
      .where(
        and(
          eq(workshopPaymentsTable.userId, input.userId),
          eq(workshopPaymentsTable.workshopId, input.workshop.id),
          eq(workshopPaymentsTable.status, "paid"),
        ),
      )
      .limit(1);
    if (paid) return { kind: "purchased" as const };

    const [pending] = await tx
      .select({ orderId: workshopPaymentsTable.orderId })
      .from(workshopPaymentsTable)
      .where(
        and(
          eq(workshopPaymentsTable.userId, input.userId),
          eq(workshopPaymentsTable.workshopId, input.workshop.id),
          sql`${workshopPaymentsTable.status} in ('creating', 'pending')`,
        ),
      )
      .limit(1);
    if (pending) return { kind: "pending" as const, orderId: pending.orderId };

    const orderId = createWorkshopOrderId();
    await tx.insert(workshopPaymentsTable).values({
      orderId,
      workshopId: input.workshop.id,
      userId: input.userId,
      standardAmount: price.standardAmount,
      discountAmount: price.discountAmount,
      amount: price.amount,
      currency: "IDR",
      status: "creating",
    });
    return { kind: "created" as const, orderId, price };
  });
}

export async function markWorkshopCheckoutCreated(orderId: string): Promise<void> {
  await db
    .update(workshopPaymentsTable)
    .set({ status: "pending", providerStatus: "checkout_created" })
    .where(
      and(
        eq(workshopPaymentsTable.orderId, orderId),
        eq(workshopPaymentsTable.status, "creating"),
      ),
    );
}

export async function markCreatingWorkshopOrderNotCreated(orderId: string): Promise<void> {
  await db
    .update(workshopPaymentsTable)
    .set({ status: "failed", providerStatus: "checkout_not_created" })
    .where(
      and(
        eq(workshopPaymentsTable.orderId, orderId),
        eq(workshopPaymentsTable.status, "creating"),
      ),
    );
}

export async function applyVerifiedWorkshopMidtransStatus(
  orderId: string,
  providerStatus: MidtransStatus,
  _options: { markNotificationDue?: boolean } = {},
): Promise<boolean> {
  if (
    providerStatus.order_id !== orderId ||
    !providerStatus.transaction_status
  ) {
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
      .from(workshopPaymentsTable)
      .where(eq(workshopPaymentsTable.orderId, orderId))
      .limit(1);
    if (
      !payment ||
      String(payment.amount) !== String(Number(providerStatus.gross_amount))
    ) {
      return false;
    }

    const status =
      payment.status === "paid" && nextStatus === "pending" ? "paid" : nextStatus;
    // Every transition into "paid" owes the buyer a confirmation email.
    // Recording this in the same update as the status flip keeps the
    // notification durable even if the process crashes before delivery.
    // The option remains accepted for callers compiled against the previous
    // API; buyer notifications are no longer limited to sweep settlements.
    const notificationDue = status === "paid" && payment.status !== "paid";
    const adminNotificationDue = status === "paid" && payment.status !== "paid";
    await tx
      .update(workshopPaymentsTable)
      .set({
        status,
        providerStatus: providerStatus.transaction_status,
        providerTransactionId: providerStatus.transaction_id ?? null,
        ...(notificationDue ? { notificationDueAt: new Date() } : {}),
        ...(adminNotificationDue ? { adminNotificationDueAt: new Date() } : {}),
      })
      .where(eq(workshopPaymentsTable.id, payment.id));
    return true;
  });
}

export async function reconcileWorkshopCheckoutFailure(
  orderId: string,
  getProviderStatus: (orderId: string) => Promise<MidtransStatus | null>,
  options: { markNotificationDue?: boolean } = {},
): Promise<"reconciled" | "not-created" | "unknown"> {
  try {
    const providerStatus = await getProviderStatus(orderId);
    if (providerStatus) {
      await applyVerifiedWorkshopMidtransStatus(orderId, providerStatus, options);
      return "reconciled";
    }
    await markCreatingWorkshopOrderNotCreated(orderId);
    return "not-created";
  } catch {
    return "unknown";
  }
}

export async function getWorkshopPaymentForUser(orderId: string, userId: string) {
  const [payment] = await db
    .select({
      orderId: workshopPaymentsTable.orderId,
      status: workshopPaymentsTable.status,
      standardAmount: workshopPaymentsTable.standardAmount,
      discountAmount: workshopPaymentsTable.discountAmount,
      amount: workshopPaymentsTable.amount,
      workshopSlug: workshopsTable.slug,
      workshopTitle: workshopsTable.title,
    })
    .from(workshopPaymentsTable)
    .innerJoin(workshopsTable, eq(workshopPaymentsTable.workshopId, workshopsTable.id))
    .where(
      and(
        eq(workshopPaymentsTable.orderId, orderId),
        eq(workshopPaymentsTable.userId, userId),
      ),
    )
    .limit(1);
  return payment;
}