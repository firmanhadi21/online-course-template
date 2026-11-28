import {
  db,
  learningPassPaymentsTable,
  lifetimeEntitlementsTable,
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
  deliverDueLearningPassNotifications,
  deliverDueWorkshopAdminNotifications,
  deliverDueWorkshopNotifications,
  reconcileStaleLearningPassPayments,
  reconcileStaleWorkshopPayments,
  runStalePaymentReconciliation,
} from "./payment-reconciliation";
import { reserveLearningPassCheckout } from "./learning-pass-payments";
import { LEARNING_PASS_AMOUNT } from "./midtrans";
import { reserveWorkshopCheckout } from "./workshop-payments";

const testUsers = new Set<string>();
const testWorkshops = new Set<string>();

async function createTestUser(label: string): Promise<string> {
  const userId = `reconcile-test-${label}-${crypto.randomUUID()}`;
  testUsers.add(userId);
  await db.insert(usersTable).values({
    id: userId,
    email: `${userId}@example.test`,
  });
  return userId;
}

async function createTestWorkshop(): Promise<Workshop> {
  const id = crypto.randomUUID();
  testWorkshops.add(id);
  const [workshop] = await db
    .insert(workshopsTable)
    .values({
      id,
      slug: `reconcile-test-${id}`,
      title: "Test Workshop",
      shortDescription: "Ringkasan",
      description: "Deskripsi",
      format: "Workshop Daring",
      pricingType: "paid",
      price: 150_000,
      availability: "available",
      capacity: null,
      status: "published",
    })
    .returning();
  return workshop;
}

async function ageLearningPassPayment(orderId: string, createdAt: Date): Promise<void> {
  await db
    .update(learningPassPaymentsTable)
    .set({ createdAt })
    .where(eq(learningPassPaymentsTable.orderId, orderId));
}

async function ageWorkshopPayment(orderId: string, createdAt: Date): Promise<void> {
  await db
    .update(workshopPaymentsTable)
    .set({ createdAt })
    .where(eq(workshopPaymentsTable.orderId, orderId));
}

async function learningPassPayment(orderId: string) {
  const [payment] = await db
    .select()
    .from(learningPassPaymentsTable)
    .where(eq(learningPassPaymentsTable.orderId, orderId))
    .limit(1);
  return payment;
}

async function workshopPayment(orderId: string) {
  const [payment] = await db
    .select()
    .from(workshopPaymentsTable)
    .where(eq(workshopPaymentsTable.orderId, orderId))
    .limit(1);
  return payment;
}

async function learningPassStatus(orderId: string) {
  return (await learningPassPayment(orderId))?.status;
}

async function workshopStatus(orderId: string) {
  return (await workshopPayment(orderId))?.status;
}

function learningPassProviderStatus(orderId: string, transactionStatus: string) {
  return {
    order_id: orderId,
    status_code: "200",
    gross_amount: String(LEARNING_PASS_AMOUNT),
    transaction_status: transactionStatus,
    transaction_id: `transaction-${orderId}`,
  };
}

function workshopProviderStatus(
  orderId: string,
  grossAmount: number,
  transactionStatus: string,
) {
  return {
    order_id: orderId,
    status_code: "200",
    gross_amount: String(grossAmount),
    transaction_status: transactionStatus,
    transaction_id: `transaction-${orderId}`,
  };
}

const oldCutoffDate = () => new Date(Date.now() - 30 * 60_000);
const staleCreatedAt = () => new Date(Date.now() - 60 * 60_000);

// The delivery functions default to sending a real email through Resend.
// Every test below passes an explicit stand-in so no test ever makes a real
// network call; tests that care about delivery behavior assert against the
// recorded/simulated calls.
function recordingNotifier(): {
  notify: (orderId: string) => Promise<void>;
  orderIds: string[];
} {
  const orderIds: string[] = [];
  return {
    orderIds,
    notify: async (orderId: string) => {
      orderIds.push(orderId);
    },
  };
}

/** A notifier that fails its first N calls, then succeeds -- for retry tests. */
function flakyNotifier(failCount: number): {
  notify: (orderId: string) => Promise<void>;
  orderIds: string[];
  attempts: number;
} {
  const orderIds: string[] = [];
  let attempts = 0;
  return {
    orderIds,
    get attempts() {
      return attempts;
    },
    notify: async (orderId: string) => {
      attempts += 1;
      if (attempts <= failCount) {
        throw new Error("Resend is temporarily unavailable");
      }
      orderIds.push(orderId);
    },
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

describe("Stale Learning Pass payment reconciliation", { concurrency: 1 }, () => {
  it("grants access and durably flags a notification for a stale payment Midtrans settled", async () => {
    const userId = await createTestUser("settled");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageLearningPassPayment(reservation.orderId, staleCreatedAt());

    const summary = await reconcileStaleLearningPassPayments(oldCutoffDate(), async (orderId) =>
      learningPassProviderStatus(orderId, "settlement"),
    );

    assert.equal(summary.checked, 1);
    assert.equal(summary.reconciled, 1);
    const payment = await learningPassPayment(reservation.orderId);
    assert.equal(payment?.status, "paid");
    // The "a notification is owed" fact is persisted on the row itself, in
    // the same transaction as the paid transition -- not just held in memory
    // -- so it survives even if the process crashes before delivery below.
    assert.ok(payment?.notificationDueAt);
    assert.equal(payment?.notifiedAt, null);
    const [entitlement] = await db
      .select()
      .from(lifetimeEntitlementsTable)
      .where(eq(lifetimeEntitlementsTable.userId, userId));
    assert.equal(entitlement?.status, "active");
  });

  it("marks a stale payment failed after Midtrans reports expiry, without flagging a notification", async () => {
    const userId = await createTestUser("expired");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageLearningPassPayment(reservation.orderId, staleCreatedAt());

    const summary = await reconcileStaleLearningPassPayments(oldCutoffDate(), async (orderId) =>
      learningPassProviderStatus(orderId, "expire"),
    );

    assert.equal(summary.reconciled, 1);
    const payment = await learningPassPayment(reservation.orderId);
    assert.equal(payment?.status, "failed");
    assert.equal(payment?.notificationDueAt, null);

    const retry = await reserveLearningPassCheckout(userId);
    assert.equal(retry.kind, "created");
  });

  it("does not touch a payment that is not old enough yet", async () => {
    const userId = await createTestUser("fresh");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    const summary = await reconcileStaleLearningPassPayments(oldCutoffDate(), async () => {
      throw new Error("should not be called for a fresh payment");
    });

    assert.equal(summary.checked, 0);
    assert.equal(await learningPassStatus(reservation.orderId), "creating");
  });

  it("counts a provider outage as unknown without failing the order", async () => {
    const userId = await createTestUser("outage");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageLearningPassPayment(reservation.orderId, staleCreatedAt());

    const summary = await reconcileStaleLearningPassPayments(oldCutoffDate(), async () => {
      throw new Error("Midtrans is unreachable");
    });

    assert.equal(summary.unknown, 1);
    assert.equal(await learningPassStatus(reservation.orderId), "creating");
  });
});

describe("Stale workshop payment reconciliation", { concurrency: 1 }, () => {
  it("marks a stale workshop payment paid and durably flags a notification once Midtrans confirms settlement", async () => {
    const userId = await createTestUser("workshop-settled");
    const workshop = await createTestWorkshop();
    const reservation = await reserveWorkshopCheckout({
      userId,
      workshop,
      hasLearningPass: false,
    });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageWorkshopPayment(reservation.orderId, staleCreatedAt());

    const summary = await reconcileStaleWorkshopPayments(oldCutoffDate(), async (orderId) =>
      workshopProviderStatus(orderId, reservation.price.amount, "settlement"),
    );

    assert.equal(summary.reconciled, 1);
    const payment = await workshopPayment(reservation.orderId);
    assert.equal(payment?.status, "paid");
    assert.ok(payment?.notificationDueAt);
    assert.equal(payment?.notifiedAt, null);
  });

  it("frees the workshop seat for retry after a stale cancelled payment, without flagging a notification", async () => {
    const userId = await createTestUser("workshop-cancelled");
    const workshop = await createTestWorkshop();
    const reservation = await reserveWorkshopCheckout({
      userId,
      workshop,
      hasLearningPass: false,
    });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageWorkshopPayment(reservation.orderId, staleCreatedAt());

    await reconcileStaleWorkshopPayments(oldCutoffDate(), async (orderId) =>
      workshopProviderStatus(orderId, reservation.price.amount, "cancel"),
    );

    const payment = await workshopPayment(reservation.orderId);
    assert.equal(payment?.status, "failed");
    assert.equal(payment?.notificationDueAt, null);
    const retry = await reserveWorkshopCheckout({ userId, workshop, hasLearningPass: false });
    assert.equal(retry.kind, "created");
  });
});

describe("Notification delivery outbox", { concurrency: 1 }, () => {
  it("delivers a due Learning Pass notification exactly once and never re-sends it", async () => {
    const userId = await createTestUser("deliver-lp");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageLearningPassPayment(reservation.orderId, staleCreatedAt());
    await reconcileStaleLearningPassPayments(oldCutoffDate(), async (orderId) =>
      learningPassProviderStatus(orderId, "settlement"),
    );

    const notifier = recordingNotifier();
    const delivery = await deliverDueLearningPassNotifications(notifier.notify);

    assert.ok(delivery.attempted >= 1);
    assert.ok(delivery.delivered >= 1);
    assert.ok(notifier.orderIds.includes(reservation.orderId));
    assert.ok((await learningPassPayment(reservation.orderId))?.notifiedAt);

    const notifiedAt = (await learningPassPayment(reservation.orderId))?.notifiedAt;

    // Already notified -- a later delivery pass must not touch this row
    // again, even though other rows left pending by other tests may still
    // be attempted in the same pass.
    await deliverDueLearningPassNotifications(async (orderId) => {
      if (orderId === reservation.orderId) {
        throw new Error("should not re-attempt an already-notified Learning Pass payment");
      }
    });
    assert.deepEqual((await learningPassPayment(reservation.orderId))?.notifiedAt, notifiedAt);
  });

  it("retries a Learning Pass notification that failed to send until it succeeds", async () => {
    const userId = await createTestUser("retry-lp");
    const reservation = await reserveLearningPassCheckout(userId);
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageLearningPassPayment(reservation.orderId, staleCreatedAt());
    await reconcileStaleLearningPassPayments(oldCutoffDate(), async (orderId) =>
      learningPassProviderStatus(orderId, "settlement"),
    );
    assert.ok((await learningPassPayment(reservation.orderId))?.notificationDueAt);

    const flaky = flakyNotifier(1);
    const failedAttempt = await deliverDueLearningPassNotifications(async (orderId) => {
      if (orderId === reservation.orderId) {
        await flaky.notify(orderId);
      }
    });
    assert.equal(failedAttempt.failed >= 1, true);
    // Still pending: not delivered, so a crash right after this would not
    // lose the buyer's notification.
    assert.equal((await learningPassPayment(reservation.orderId))?.notifiedAt, null);

    const retryAttempt = await deliverDueLearningPassNotifications(async (orderId) => {
      if (orderId === reservation.orderId) {
        await flaky.notify(orderId);
      }
    });
    assert.ok(flaky.orderIds.includes(reservation.orderId));
    assert.ok((await learningPassPayment(reservation.orderId))?.notifiedAt);
    assert.equal(retryAttempt.delivered >= 1, true);
  });

  it("delivers a due workshop notification exactly once and retries a failed send", async () => {
    const userId = await createTestUser("deliver-ws");
    const workshop = await createTestWorkshop();
    const reservation = await reserveWorkshopCheckout({
      userId,
      workshop,
      hasLearningPass: false,
    });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;
    await ageWorkshopPayment(reservation.orderId, staleCreatedAt());
    await reconcileStaleWorkshopPayments(oldCutoffDate(), async (orderId) =>
      workshopProviderStatus(orderId, reservation.price.amount, "settlement"),
    );

    const flaky = flakyNotifier(1);
    const failedAttempt = await deliverDueWorkshopNotifications(async (orderId) => {
      if (orderId === reservation.orderId) await flaky.notify(orderId);
    });
    assert.equal(failedAttempt.failed >= 1, true);
    assert.equal((await workshopPayment(reservation.orderId))?.notifiedAt, null);

    await deliverDueWorkshopNotifications(async (orderId) => {
      if (orderId === reservation.orderId) await flaky.notify(orderId);
    });
    assert.ok(flaky.orderIds.includes(reservation.orderId));
    const notifiedAt = (await workshopPayment(reservation.orderId))?.notifiedAt;
    assert.ok(notifiedAt);

    await deliverDueWorkshopNotifications(async (orderId) => {
      if (orderId === reservation.orderId) {
        throw new Error("should not re-attempt an already-notified workshop payment");
      }
    });
    assert.deepEqual((await workshopPayment(reservation.orderId))?.notifiedAt, notifiedAt);
  });

  it("delivers a paid workshop admin notification exactly once and retries a failed send", async () => {
    const userId = await createTestUser("deliver-ws-admin");
    const workshop = await createTestWorkshop();
    const reservation = await reserveWorkshopCheckout({
      userId,
      workshop,
      hasLearningPass: false,
    });
    assert.equal(reservation.kind, "created");
    if (reservation.kind !== "created") return;

    await ageWorkshopPayment(reservation.orderId, staleCreatedAt());
    await reconcileStaleWorkshopPayments(oldCutoffDate(), async (orderId) =>
      workshopProviderStatus(orderId, reservation.price.amount, "settlement"),
    );

    const paymentAfterSettlement = await workshopPayment(reservation.orderId);
    assert.ok(paymentAfterSettlement?.adminNotificationDueAt);
    assert.equal(paymentAfterSettlement?.adminNotifiedAt, null);

    const flaky = flakyNotifier(1);
    const failedAttempt = await deliverDueWorkshopAdminNotifications(async (orderId) => {
      if (orderId === reservation.orderId) await flaky.notify(orderId);
    });
    assert.equal(failedAttempt.failed >= 1, true);
    assert.equal((await workshopPayment(reservation.orderId))?.adminNotifiedAt, null);

    const retryAttempt = await deliverDueWorkshopAdminNotifications(async (orderId) => {
      if (orderId === reservation.orderId) await flaky.notify(orderId);
    });
    assert.ok(flaky.orderIds.includes(reservation.orderId));
    assert.ok((await workshopPayment(reservation.orderId))?.adminNotifiedAt);
    assert.equal(retryAttempt.delivered >= 1, true);

    await deliverDueWorkshopAdminNotifications(async (orderId) => {
      if (orderId === reservation.orderId) {
        throw new Error("should not re-attempt an already-notified admin payment");
      }
    });
  });

  it("deprioritizes a persistently failing row so a newer notification isn't starved", async () => {
    // Row A becomes due first and always fails to send (e.g. a
    // misconfigured sender). Row B becomes due afterwards. With a batch
    // limit of 1 per tick and no attempt tracking, A would occupy every
    // batch forever and B would never be attempted. Attempt tracking must
    // let B jump ahead of A once A has been tried and failed.
    const userA = await createTestUser("starve-a");
    const reservationA = await reserveLearningPassCheckout(userA);
    assert.equal(reservationA.kind, "created");
    if (reservationA.kind !== "created") return;
    await ageLearningPassPayment(reservationA.orderId, staleCreatedAt());
    await reconcileStaleLearningPassPayments(oldCutoffDate(), async (orderId) =>
      learningPassProviderStatus(orderId, "settlement"),
    );

    const userB = await createTestUser("starve-b");
    const reservationB = await reserveLearningPassCheckout(userB);
    assert.equal(reservationB.kind, "created");
    if (reservationB.kind !== "created") return;
    await ageLearningPassPayment(reservationB.orderId, staleCreatedAt());
    await reconcileStaleLearningPassPayments(oldCutoffDate(), async (orderId) =>
      learningPassProviderStatus(orderId, "settlement"),
    );

    assert.ok((await learningPassPayment(reservationA.orderId))?.notificationDueAt);
    assert.ok((await learningPassPayment(reservationB.orderId))?.notificationDueAt);

    const notifyOnly = (target: string, impl: (orderId: string) => Promise<void>) =>
      async (orderId: string) => {
        if (orderId === target) await impl(orderId);
      };

    // Tick 1: A is due first and never attempted, so it's picked over B --
    // and it fails.
    const tick1 = await deliverDueLearningPassNotifications(
      notifyOnly(reservationA.orderId, async () => {
        throw new Error("sender misconfigured");
      }),
      1,
    );
    assert.equal(tick1.attempted, 1);
    assert.equal(tick1.failed, 1);
    assert.equal((await learningPassPayment(reservationA.orderId))?.notifiedAt, null);
    assert.equal((await learningPassPayment(reservationB.orderId))?.notifiedAt, null);

    // Tick 2: A has now been attempted (and failed) while B never has, so B
    // -- not A -- gets this tick's only slot and succeeds.
    const bNotifier = recordingNotifier();
    const tick2 = await deliverDueLearningPassNotifications(
      notifyOnly(reservationB.orderId, bNotifier.notify),
      1,
    );
    assert.equal(tick2.attempted, 1);
    assert.equal(tick2.delivered, 1);
    assert.ok(bNotifier.orderIds.includes(reservationB.orderId));
    assert.ok((await learningPassPayment(reservationB.orderId))?.notifiedAt);
    // A is still pending -- deprioritized, not lost.
    assert.equal((await learningPassPayment(reservationA.orderId))?.notifiedAt, null);

    // Tick 3: B is now notified and excluded, so A is retried and can
    // finally succeed once its sender issue is resolved.
    const aNotifier = recordingNotifier();
    const tick3 = await deliverDueLearningPassNotifications(
      notifyOnly(reservationA.orderId, aNotifier.notify),
      1,
    );
    assert.equal(tick3.delivered, 1);
    assert.ok((await learningPassPayment(reservationA.orderId))?.notifiedAt);
  });
});

describe("Combined stale payment sweep", { concurrency: 1 }, () => {
  it("reconciles and notifies for both Learning Pass and workshop payments in one run", async () => {
    const previousStaleAfter = process.env.PAYMENT_RECONCILE_STALE_MINUTES;
    process.env.PAYMENT_RECONCILE_STALE_MINUTES = "5";
    try {
      const learningPassUserId = await createTestUser("sweep-lp");
      const learningPassReservation = await reserveLearningPassCheckout(learningPassUserId);
      assert.equal(learningPassReservation.kind, "created");
      if (learningPassReservation.kind !== "created") return;
      await ageLearningPassPayment(learningPassReservation.orderId, staleCreatedAt());

      const workshopUserId = await createTestUser("sweep-ws");
      const workshop = await createTestWorkshop();
      const workshopReservation = await reserveWorkshopCheckout({
        userId: workshopUserId,
        workshop,
        hasLearningPass: false,
      });
      assert.equal(workshopReservation.kind, "created");
      if (workshopReservation.kind !== "created") return;
      await ageWorkshopPayment(workshopReservation.orderId, staleCreatedAt());

      const learningPassNotifier = recordingNotifier();
      const workshopNotifier = recordingNotifier();
      const result = await runStalePaymentReconciliation(
        async (orderId) =>
          orderId.startsWith("LP-")
            ? learningPassProviderStatus(orderId, "settlement")
            : workshopProviderStatus(orderId, workshopReservation.price.amount, "settlement"),
        learningPassNotifier.notify,
        workshopNotifier.notify,
      );

      assert.ok(result.learningPass.checked >= 1);
      assert.ok(result.workshop.checked >= 1);
      assert.equal(await learningPassStatus(learningPassReservation.orderId), "paid");
      assert.equal(await workshopStatus(workshopReservation.orderId), "paid");
      assert.ok((await learningPassPayment(learningPassReservation.orderId))?.notifiedAt);
      assert.ok((await workshopPayment(workshopReservation.orderId))?.notifiedAt);
      // Other tests in this file can leave their own stale/pending rows
      // behind, and this sweep's wide date cutoff and outbox delivery may
      // legitimately pick those up too -- so assert this order was
      // notified, not that it was the only one.
      assert.ok(learningPassNotifier.orderIds.includes(learningPassReservation.orderId));
      assert.ok(workshopNotifier.orderIds.includes(workshopReservation.orderId));
    } finally {
      if (previousStaleAfter === undefined) {
        delete process.env.PAYMENT_RECONCILE_STALE_MINUTES;
      } else {
        process.env.PAYMENT_RECONCILE_STALE_MINUTES = previousStaleAfter;
      }
    }
  });
});
