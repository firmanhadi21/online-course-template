import {
  db,
  learningPassPaymentsTable,
  lifetimeEntitlementsTable,
  manualPassGrantsTable,
  pool,
  usersTable,
} from "@workspace/db";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";

import {
  claimPendingManualPassGrant,
  createActiveManualPassGrant,
  ManualPassGrantError,
  normalizeManualPassGrantEmail,
  recordPendingManualPassGrant,
} from "./manual-pass-grants";
import { applyVerifiedMidtransStatus } from "./learning-pass-payments";
import { LEARNING_PASS_AMOUNT } from "./midtrans";

const userIds = new Set<string>();
const grantEmails = new Set<string>();

async function createUser(label: string): Promise<string> {
  const id = `manual-grant-test-${label}-${crypto.randomUUID()}`;
  userIds.add(id);
  await db.insert(usersTable).values({ id, email: `${id}@example.test` });
  return id;
}

async function grantForEmail(email: string) {
  const [grant] = await db
    .select()
    .from(manualPassGrantsTable)
    .where(eq(manualPassGrantsTable.email, email))
    .limit(1);
  return grant;
}

async function entitlementFor(userId: string) {
  const [entitlement] = await db
    .select()
    .from(lifetimeEntitlementsTable)
    .where(eq(lifetimeEntitlementsTable.userId, userId))
    .limit(1);
  return entitlement;
}

before(async () => {
  await pool.query("select 1");
});

after(async () => {
  for (const email of grantEmails) {
    await db
      .delete(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email));
  }
  for (const userId of userIds) {
    await db.delete(usersTable).where(eq(usersTable.id, userId));
  }
  await pool.end();
});

describe("manual Learning Pass grants", { concurrency: 1 }, () => {
  it("normalizes and validates email addresses server-side", () => {
    assert.equal(
      normalizeManualPassGrantEmail("  Learner+One@Example.TEST "),
      "learner+one@example.test",
    );
    assert.throws(
      () => normalizeManualPassGrantEmail("not-an-email"),
      ManualPassGrantError,
    );
  });

  it("grants a verified existing account with an auditable admin provider reference", async () => {
    const adminId = await createUser("admin");
    const userId = await createUser("existing");
    const email = `existing-${crypto.randomUUID()}@example.test`;
    grantEmails.add(email);

    const grant = await createActiveManualPassGrant({
      email,
      userId,
      createdByUserId: adminId,
    });
    const entitlement = await entitlementFor(userId);

    assert.equal(grant.status, "active");
    assert.equal(grant.email, email);
    assert.equal(entitlement?.provider, "admin_grant");
    assert.equal(entitlement?.providerReference, `manual-pass-grant:${grant.id}`);
    assert.ok(grant.activatedAt);

    await assert.rejects(
      createActiveManualPassGrant({
        email,
        userId,
        createdByUserId: adminId,
      }),
      (error: unknown) =>
        error instanceof ManualPassGrantError && error.code === "duplicate",
    );
  });

  it("refuses to overwrite an active pass or unresolved checkout payment", async () => {
    const adminId = await createUser("safety-admin");
    const activeUserId = await createUser("active");
    const paymentUserId = await createUser("pending-payment");
    await db.insert(lifetimeEntitlementsTable).values({
      userId: activeUserId,
      status: "active",
      provider: "midtrans",
      providerReference: `paid-${crypto.randomUUID()}`,
    });
    await db.insert(learningPassPaymentsTable).values({
      orderId: `manual-pending-${crypto.randomUUID()}`,
      userId: paymentUserId,
      amount: 1,
      status: "pending",
    });

    await assert.rejects(
      createActiveManualPassGrant({
        email: `active-${crypto.randomUUID()}@example.test`,
        userId: activeUserId,
        createdByUserId: adminId,
      }),
      (error: unknown) =>
        error instanceof ManualPassGrantError && error.code === "active",
    );
    await assert.rejects(
      createActiveManualPassGrant({
        email: `payment-${crypto.randomUUID()}@example.test`,
        userId: paymentUserId,
        createdByUserId: adminId,
      }),
      (error: unknown) =>
        error instanceof ManualPassGrantError &&
        error.code === "pending_payment",
    );
  });

  it("claims a pending invite only for a matching verified session email and is idempotent", async () => {
    const adminId = await createUser("invite-admin");
    const userId = await createUser("invitee");
    const email = `invite-${crypto.randomUUID()}@example.test`;
    grantEmails.add(email);
    const grant = await recordPendingManualPassGrant({
      email,
      createdByUserId: adminId,
      clerkInvitationId: `invitation-${crypto.randomUUID()}`,
    });

    assert.equal(
      await claimPendingManualPassGrant(userId, "other@example.test"),
      false,
    );
    assert.equal((await grantForEmail(email))?.status, "pending");
    assert.equal(await claimPendingManualPassGrant(userId, email), true);
    assert.equal(await claimPendingManualPassGrant(userId, email), false);

    const claimed = await grantForEmail(email);
    const entitlement = await entitlementFor(userId);
    assert.equal(claimed?.status, "active");
    assert.equal(claimed?.userId, userId);
    assert.equal(entitlement?.provider, "admin_grant");
    assert.equal(
      entitlement?.providerReference,
      `manual-pass-grant:${grant.id}`,
    );
  });

  it("transfers a paid entitlement to the manual grant so a refund does not revoke access", async () => {
    const adminId = await createUser("paid-admin");
    const userId = await createUser("paid-user");
    const email = `paid-${crypto.randomUUID()}@example.test`;
    grantEmails.add(email);
    const orderId = `manual-grant-paid-${crypto.randomUUID()}`;
    await recordPendingManualPassGrant({
      email,
      createdByUserId: adminId,
      clerkInvitationId: `invitation-${crypto.randomUUID()}`,
    });
    await db.insert(learningPassPaymentsTable).values({
      orderId,
      userId,
      amount: LEARNING_PASS_AMOUNT,
      status: "paid",
    });
    await db.insert(lifetimeEntitlementsTable).values({
      userId,
      status: "active",
      provider: "midtrans",
      providerReference: orderId,
    });

    assert.equal(await claimPendingManualPassGrant(userId, email), true);
    const transferred = await entitlementFor(userId);
    assert.equal(transferred?.provider, "admin_grant");
    assert.equal(
      transferred?.providerReference,
      `manual-pass-grant:${(await grantForEmail(email))?.id}`,
    );

    await applyVerifiedMidtransStatus(orderId, {
      order_id: orderId,
      status_code: "200",
      gross_amount: String(LEARNING_PASS_AMOUNT),
      transaction_status: "refund",
      transaction_id: `refund-${orderId}`,
    });

    const payment = await db
      .select({ status: learningPassPaymentsTable.status })
      .from(learningPassPaymentsTable)
      .where(eq(learningPassPaymentsTable.orderId, orderId))
      .limit(1);
    const afterRefund = await entitlementFor(userId);
    assert.equal(payment[0]?.status, "failed");
    assert.equal(afterRefund?.status, "active");
    assert.equal(afterRefund?.provider, "admin_grant");
    assert.equal(afterRefund?.providerReference, transferred?.providerReference);
    assert.equal((await grantForEmail(email))?.status, "active");
  });
});