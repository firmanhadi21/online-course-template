import {
  db,
  pool,
  usersTable,
  workshopPaymentsTable,
  workshopsTable,
  type Workshop,
} from "@workspace/db";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";

import {
  applyVerifiedWorkshopMidtransStatus,
  calculateWorkshopPrice,
  isPaidWorkshop,
  normalizeWorkshopPricingType,
  reconcileWorkshopCheckoutFailure,
  reserveWorkshopCheckout,
} from "./workshop-payments";

const testUsers = new Set<string>();
const testWorkshops = new Set<string>();

async function createTestUser(label: string): Promise<string> {
  const userId = `workshop-payment-test-${label}-${crypto.randomUUID()}`;
  testUsers.add(userId);
  await db.insert(usersTable).values({
    id: userId,
    email: `${userId}@example.test`,
  });
  return userId;
}

async function createTestWorkshop(input: {
  pricingType: string;
  price: number;
}): Promise<Workshop> {
  const id = crypto.randomUUID();
  testWorkshops.add(id);
  const slug = `workshop-test-${id}`;
  const [workshop] = await db
    .insert(workshopsTable)
    .values({
      id,
      slug,
      title: "Test Workshop",
      shortDescription: "Ringkasan",
      description: "Deskripsi",
      format: "Workshop Daring",
      pricingType: input.pricingType,
      price: input.price,
      availability: "available",
      capacity: null,
      status: "published",
    })
    .returning();
  return workshop;
}

async function paymentFor(orderId: string) {
  const [payment] = await db
    .select()
    .from(workshopPaymentsTable)
    .where(eq(workshopPaymentsTable.orderId, orderId))
    .limit(1);
  return payment;
}

function providerStatus(
  orderId: string,
  grossAmount: number,
  transactionStatus: string,
  fraudStatus?: string,
) {
  return {
    order_id: orderId,
    status_code: "200",
    gross_amount: String(grossAmount),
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
  for (const workshopId of testWorkshops) {
    await db.delete(workshopsTable).where(eq(workshopsTable.id, workshopId));
  }
  await pool.end();
});

describe("Workshop discount pricing", () => {
  it("normalizes legacy exclusive workshop records to paid pricing", () => {
    assert.equal(normalizeWorkshopPricingType("exclusive"), "paid");
    assert.equal(normalizeWorkshopPricingType("paid"), "paid");
    assert.equal(normalizeWorkshopPricingType("free"), "free");
  });

  it("keeps the Learning Pass discount for a legacy paid workshop record", () => {
    const price = calculateWorkshopPrice({
      standardAmount: 150_000,
      pricingType: "exclusive",
      hasLearningPass: true,
    });
    assert.deepEqual(price, { standardAmount: 150_000, discountAmount: 45_000, amount: 105_000 });
  });

  it("applies no discount to free workshops even with a Learning Pass", () => {
    const price = calculateWorkshopPrice({
      standardAmount: 0,
      pricingType: "free",
      hasLearningPass: true,
    });
    assert.deepEqual(price, { standardAmount: 0, discountAmount: 0, amount: 0 });
  });

  it("applies no discount to paid workshops without a Learning Pass", () => {
    const price = calculateWorkshopPrice({
      standardAmount: 150_000,
      pricingType: "paid",
      hasLearningPass: false,
    });
    assert.deepEqual(price, { standardAmount: 150_000, discountAmount: 0, amount: 150_000 });
  });

  it("applies a floored 30% discount to paid workshops with a Learning Pass", () => {
    const price = calculateWorkshopPrice({
      standardAmount: 150_000,
      pricingType: "paid",
      hasLearningPass: true,
    });
    assert.deepEqual(price, { standardAmount: 150_000, discountAmount: 45_000, amount: 105_000 });
  });

  it("floors fractional discount amounts", () => {
    const price = calculateWorkshopPrice({
      standardAmount: 100_001,
      pricingType: "paid",
      hasLearningPass: true,
    });
    assert.equal(price.discountAmount, Math.floor((100_001 * 30) / 100));
    assert.equal(price.amount, 100_001 - price.discountAmount);
  });

  it("never treats a webinar as a payable workshop", () => {
    assert.equal(
      isPaidWorkshop({
        eventType: "webinar",
        pricingType: "paid",
        price: 150_000,
      }),
      false,
    );
    assert.equal(
      isPaidWorkshop({
        eventType: "workshop",
        pricingType: "paid",
        price: 150_000,
      }),
      true,
    );
  });
});

describe("Workshop payment safety", { concurrency: 1 }, () => {
  it("allows concurrent checkout requests to reserve only one payable order", async () => {
    const userId = await createTestUser("concurrent");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });

    const reservations = await Promise.all(
      Array.from({ length: 8 }, () =>
        reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false })),
    );
    const created = reservations.filter((item) => item.kind === "created");
    const pending = reservations.filter((item) => item.kind === "pending");

    assert.equal(created.length, 1);
    assert.equal(pending.length, 7);
  });

  it("keeps duplicate and out-of-order provider updates idempotent", async () => {
    const userId = await createTestUser("idempotent");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    const settled = providerStatus(reservation.orderId, reservation.price.amount, "settlement");
    await Promise.all([
      applyVerifiedWorkshopMidtransStatus(reservation.orderId, settled),
      applyVerifiedWorkshopMidtransStatus(reservation.orderId, settled),
    ]);
    await applyVerifiedWorkshopMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, reservation.price.amount, "pending"),
    );

    assert.equal((await paymentFor(reservation.orderId))?.status, "paid");
  });

  it("records the discounted price snapshot for a Learning Pass holder", async () => {
    const userId = await createTestUser("discount-snapshot");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: true });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    assert.equal(reservation.price.amount, 105_000);
    const payment = await paymentFor(reservation.orderId);
    assert.equal(payment?.standardAmount, 150_000);
    assert.equal(payment?.discountAmount, 45_000);
    assert.equal(payment?.amount, 105_000);
  });

  it("rejects a verified status whose gross amount does not match the stored snapshot", async () => {
    const userId = await createTestUser("amount-tamper");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    const applied = await applyVerifiedWorkshopMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, 1, "settlement"),
    );

    assert.equal(applied, false);
    assert.notEqual((await paymentFor(reservation.orderId))?.status, "paid");
  });

  it("marks a purchased workshop as already owned on a second reservation attempt", async () => {
    const userId = await createTestUser("purchased");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await applyVerifiedWorkshopMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, reservation.price.amount, "settlement"),
    );

    const again = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.deepEqual(again, { kind: "purchased" });
  });

  for (const failedStatus of ["cancel", "expire", "deny"]) {
    it(`marks the payment failed after ${failedStatus}`, async () => {
      const userId = await createTestUser(`failure-${failedStatus}`);
      const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
      const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      await applyVerifiedWorkshopMidtransStatus(
        reservation.orderId,
        providerStatus(reservation.orderId, reservation.price.amount, failedStatus),
      );

      assert.equal((await paymentFor(reservation.orderId))?.status, "failed");
    });
  }

  it("blocks a second charge while a timed-out create is reconciled", async () => {
    const userId = await createTestUser("timeout");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const first = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(first.kind, "created");
    if (first.kind !== "created") return;

    const unknown = await reconcileWorkshopCheckoutFailure(first.orderId, async () => {
      throw new Error("provider timeout");
    });
    const retry = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });

    assert.equal(unknown, "unknown");
    assert.deepEqual(retry, { kind: "pending", orderId: first.orderId });

    const reconciled = await reconcileWorkshopCheckoutFailure(
      first.orderId,
      async (orderId) => providerStatus(orderId, first.price.amount, "settlement"),
    );
    const afterSettlement = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });

    assert.equal(reconciled, "reconciled");
    assert.deepEqual(afterSettlement, { kind: "purchased" });
  });

  it("flags both buyer and admin notifications for a webhook or on-visit settlement", async () => {
    const userId = await createTestUser("no-notify-by-default");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await applyVerifiedWorkshopMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, reservation.price.amount, "settlement"),
    );

    const payment = await paymentFor(reservation.orderId);
    assert.equal(payment?.status, "paid");
    assert.ok(payment?.notificationDueAt);
    assert.equal(payment?.notifiedAt, null);
    assert.ok(payment?.adminNotificationDueAt);
    assert.equal(payment?.adminNotifiedAt, null);
  });

  it("keeps buyer and admin notification due timestamps stable across duplicate paid updates", async () => {
    const userId = await createTestUser("notify-opt-in");
    const workshop = await createTestWorkshop({ pricingType: "paid", price: 150_000 });
    const reservation = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await applyVerifiedWorkshopMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, reservation.price.amount, "settlement"),
    );
    const firstDueAt = (await paymentFor(reservation.orderId))?.notificationDueAt;
    const firstAdminDueAt = (await paymentFor(reservation.orderId))?.adminNotificationDueAt;
    assert.ok(firstDueAt);
    assert.ok(firstAdminDueAt);

    await applyVerifiedWorkshopMidtransStatus(
      reservation.orderId,
      providerStatus(reservation.orderId, reservation.price.amount, "pending"),
    );
    assert.deepEqual(
      (await paymentFor(reservation.orderId))?.notificationDueAt,
      firstDueAt,
    );
    assert.deepEqual(
      (await paymentFor(reservation.orderId))?.adminNotificationDueAt,
      firstAdminDueAt,
    );
  });
});
