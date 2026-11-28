import {
  db,
  learningPassPaymentsTable,
  lifetimeEntitlementsTable,
  pool,
  usersTable,
} from "@workspace/db";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";

import {
  applyVerifiedMidtransStatus,
  reconcileLearningPassCheckoutFailure,
  reserveLearningPassCheckout,
} from "./learning-pass-payments";
import {
  LEARNING_PASS_AMOUNT,
  quoteLearningPass,
} from "./midtrans";

const testUsers = new Set<string>();

async function createTestUser(label: string): Promise<string> {
  const userId = `payment-test-${label}-${crypto.randomUUID()}`;
  testUsers.add(userId);
  await db.insert(usersTable).values({
    id: userId,
    email: `${userId}@example.test`,
  });
  return userId;
}

async function paymentFor(orderId: string) {
  const [payment] = await db
    .select()
    .from(learningPassPaymentsTable)
    .where(eq(learningPassPaymentsTable.orderId, orderId))
    .limit(1);
  return payment;
}

async function entitlementFor(userId: string) {
  const [entitlement] = await db
    .select()
    .from(lifetimeEntitlementsTable)
    .where(eq(lifetimeEntitlementsTable.userId, userId))
    .limit(1);
  return entitlement;
}

function providerStatus(
  orderId: string,
  transactionStatus: string,
  fraudStatus?: string,
  amount = LEARNING_PASS_AMOUNT,
) {
  return {
    order_id: orderId,
    status_code: "200",
    gross_amount: String(amount),
    transaction_status: transactionStatus,
    fraud_status: fraudStatus,
    transaction_id: `transaction-${orderId}`,
  };
}

before(async () => {
  await pool.query("select 1");
});

after(async () => {
  for (const userId of testUsers) {
    await db.delete(usersTable).where(eq(usersTable.id, userId));
  }
  await pool.end();
});

describe("Learning Pass payment safety", { concurrency: 1 }, () => {
  it("quotes WELCOME50 as IDR 74,500 and defaults to the full price", () => {
    assert.deepEqual(quoteLearningPass(" welcome50 "), {
      standardAmount: 149_000,
      discountAmount: 74_500,
      amount: 74_500,
      currency: "IDR",
      promoCode: "WELCOME50",
    });
    assert.deepEqual(quoteLearningPass(), {
      standardAmount: 149_000,
      discountAmount: 0,
      amount: 149_000,
      currency: "IDR",
      promoCode: null,
    });
    assert.equal(quoteLearningPass("NOT-A-CODE"), null);
  });

  it("stores the server-calculated discounted amount on the order", async () => {
    const userId = await createTestUser("discounted-order");
    const quote = quoteLearningPass("WELCOME50");
    assert.ok(quote);
    const reservation = await reserveLearningPassCheckout(userId, quote);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    const payment = await paymentFor(reservation.orderId);
    assert.equal(reservation.amount, 74_500);
    assert.equal(reservation.discountAmount, 74_500);
    assert.equal(payment?.amount, 74_500);
    assert.equal(payment?.promoCode, "WELCOME50");
    assert.equal(payment?.discountAmount, 74_500);
  });

  it("allows concurrent checkout requests to reserve only one payable order", async () => {
    const userId = await createTestUser("concurrent");

    const reservations = await Promise.all(
      Array.from({ length: 8 }, () => reserveLearningPassCheckout(userId)),
    );
    const created = reservations.filter((item) => item.kind === "created");
    const pending = reservations.filter((item) => item.kind === "pending");

    assert.equal(created.length, 1);
    assert.equal(pending.length, 7);
    assert.equal(
      new Set(reservations.flatMap((item) => ("orderId" in item ? [item.orderId] : [])))
        .size,
      1,
    );
  });

  it("keeps duplicate and out-of-order provider updates idempotent", async () => {
    const userId = await createTestUser("idempotent");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    const settled = providerStatus(reservation.orderId, "settlement");
    await Promise.all([
      applyVerifiedMidtransStatus(reservation.orderId, settled),
      applyVerifiedMidtransStatus(reservation.orderId, settled),
    ]);
    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "pending"),
    );

    assert.equal((await paymentFor(reservation.orderId))?.status, "paid");
    assert.equal((await entitlementFor(userId))?.status, "active");
    const entitlements = await db
      .select()
      .from(lifetimeEntitlementsTable)
      .where(eq(lifetimeEntitlementsTable.userId, userId));
    assert.equal(entitlements.length, 1);
  });

  it("rejects Core status amount mismatches against the order's stored discounted amount", async () => {
    const userId = await createTestUser("discount-amount-mismatch");
    const quote = quoteLearningPass("WELCOME50");
    assert.ok(quote);
    const reservation = await reserveLearningPassCheckout(userId, quote);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    assert.equal(
      await applyVerifiedMidtransStatus(
        reservation.orderId,
        providerStatus(reservation.orderId, "settlement", undefined, LEARNING_PASS_AMOUNT),
      ),
      false,
    );
    assert.notEqual((await paymentFor(reservation.orderId))?.status, "paid");
    assert.equal(await entitlementFor(userId), undefined);

    assert.equal(
      await applyVerifiedMidtransStatus(
        reservation.orderId,
        providerStatus(reservation.orderId, "settlement", undefined, 74_500),
      ),
      true,
    );
    assert.equal((await entitlementFor(userId))?.status, "active");
  });

  it("does not replace an active admin grant when a late Learning Pass settles", async () => {
    const userId = await createTestUser("late-paid-admin-grant");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await db.insert(lifetimeEntitlementsTable).values({
      userId,
      status: "active",
      provider: "admin_grant",
      providerReference: `manual-${userId}`,
    });
    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "settlement"),
    );
    const entitlement = await entitlementFor(userId);
    assert.equal(entitlement?.provider, "admin_grant");
    assert.equal(entitlement?.providerReference, `manual-${userId}`);
    assert.equal(entitlement?.status, "active");
  });

  for (const successful of [
    { transactionStatus: "settlement" },
    { transactionStatus: "capture", fraudStatus: "accept" },
  ]) {
    it(`activates exactly one entitlement for ${successful.transactionStatus}`, async () => {
      const userId = await createTestUser(`success-${successful.transactionStatus}`);
      const reservation = await reserveLearningPassCheckout(userId);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      await applyVerifiedMidtransStatus(
        reservation.orderId,
        providerStatus(
          reservation.orderId,
          successful.transactionStatus,
          successful.fraudStatus,
        ),
      );

      assert.equal((await paymentFor(reservation.orderId))?.status, "paid");
      assert.equal((await entitlementFor(userId))?.status, "active");
    });
  }

  for (const failedStatus of [
    "cancel",
    "expire",
    "refund",
    "deny",
    "chargeback",
  ]) {
    it(`does not leave access active after ${failedStatus}`, async () => {
      const userId = await createTestUser(`failure-${failedStatus}`);
      const reservation = await reserveLearningPassCheckout(userId);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      await applyVerifiedMidtransStatus(
        reservation.orderId,
        providerStatus(reservation.orderId, "settlement"),
      );
      await applyVerifiedMidtransStatus(
        reservation.orderId,
        providerStatus(reservation.orderId, failedStatus),
      );

      assert.equal((await paymentFor(reservation.orderId))?.status, "failed");
      assert.equal((await entitlementFor(userId))?.status, "revoked");
    });
  }

  it("keeps refunds terminal when an older settlement arrives late", async () => {
    const userId = await createTestUser("stale-settlement-after-refund");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    const settlement = providerStatus(reservation.orderId, "settlement");
    await applyVerifiedMidtransStatus(reservation.orderId, settlement);
    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "refund"),
    );
    await applyVerifiedMidtransStatus(reservation.orderId, settlement);

    assert.equal((await paymentFor(reservation.orderId))?.status, "failed");
    assert.equal((await paymentFor(reservation.orderId))?.providerStatus, "refund");
    assert.equal((await entitlementFor(userId))?.status, "revoked");
  });

  it("does not revoke an active admin grant when a Learning Pass is refunded", async () => {
    const userId = await createTestUser("admin-grant-refund");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await db.insert(lifetimeEntitlementsTable).values({
      userId,
      status: "active",
      provider: "admin_grant",
      providerReference: `manual-refund-${userId}`,
    });
    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "settlement"),
    );
    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "refund"),
    );

    const entitlement = await entitlementFor(userId);
    assert.equal((await paymentFor(reservation.orderId))?.status, "failed");
    assert.equal(entitlement?.provider, "admin_grant");
    assert.equal(entitlement?.providerReference, `manual-refund-${userId}`);
    assert.equal(entitlement?.status, "active");
  });

  it("does not activate access for a capture with rejected fraud status", async () => {
    const userId = await createTestUser("fraud-rejected");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "capture", "deny"),
    );

    assert.notEqual((await paymentFor(reservation.orderId))?.status, "paid");
    assert.equal(await entitlementFor(userId), undefined);
  });

  it("blocks a second charge while a timed-out create is reconciled", async () => {
    const userId = await createTestUser("timeout");
    const first = await reserveLearningPassCheckout(userId);
    assert.equal(first.kind, "created");
    if (first.kind !== "created") return;

    const unknown = await reconcileLearningPassCheckoutFailure(first.orderId, async () => {
      throw new Error("provider timeout");
    });
    const retry = await reserveLearningPassCheckout(userId);

    assert.equal(unknown, "unknown");
    assert.deepEqual(retry, { kind: "pending", orderId: first.orderId });

    const reconciled = await reconcileLearningPassCheckoutFailure(
      first.orderId,
      async (orderId) => providerStatus(orderId, "settlement"),
    );
    const afterSettlement = await reserveLearningPassCheckout(userId);

    assert.equal(reconciled, "reconciled");
    assert.deepEqual(afterSettlement, { kind: "active" });
  });

  it("never marks a notification due for a webhook or on-visit settlement", async () => {
    const userId = await createTestUser("no-notify-by-default");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "settlement"),
    );

    const payment = await paymentFor(reservation.orderId);
    assert.equal(payment?.status, "paid");
    assert.equal(payment?.notificationDueAt, null);
    assert.equal(payment?.notifiedAt, null);
  });

  it("marks a notification due only when the caller opts in, and only once", async () => {
    const userId = await createTestUser("notify-opt-in");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "settlement"),
      { markNotificationDue: true },
    );
    const firstDueAt = (await paymentFor(reservation.orderId))?.notificationDueAt;
    assert.ok(firstDueAt);

    // A later duplicate/out-of-order update for an already-paid order must
    // not re-flag a notification -- the row already left "creating"/"pending"
    // for good, so this is not a fresh transition.
    await applyVerifiedMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, "pending"),
      { markNotificationDue: true },
    );
    assert.deepEqual(
      (await paymentFor(reservation.orderId))?.notificationDueAt,
      firstDueAt,
    );
  });
});