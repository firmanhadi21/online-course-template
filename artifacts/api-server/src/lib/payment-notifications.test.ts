import {
  db,
  learningPassPaymentsTable,
  pool,
  usersTable,
  workshopPaymentsTable,
  workshopsTable,
  type Workshop,
} from "@workspace/db";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { site } from "@workspace/site-config";

import { LEARNING_PASS_AMOUNT } from "./midtrans";
import {
  notifyLearningPassPaymentSettled,
  notifyWorkshopPaymentAdmin,
  notifyWorkshopPaymentSettled,
} from "./payment-notifications";

const testUsers = new Set<string>();
const testWorkshops = new Set<string>();

async function createTestUser(label: string, email: string | null): Promise<string> {
  const userId = `notify-test-${label}-${crypto.randomUUID()}`;
  testUsers.add(userId);
  await db.insert(usersTable).values({ id: userId, email });
  return userId;
}

async function createTestWorkshop(): Promise<Workshop> {
  const id = crypto.randomUUID();
  testWorkshops.add(id);
  const [workshop] = await db
    .insert(workshopsTable)
    .values({
      id,
      slug: `notify-test-${id}`,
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

// Intercepts only the Resend proxy call (identified by its URL suffix) so
// the notify functions run their real code path -- including fromAddress()
// reading RESEND_FROM_EMAIL and the actual sendEmail() HTTP call shape --
// without making a live network call to Resend itself. Any other fetch
// (e.g. the connectors SDK's own identity/auth calls) passes through
// untouched.
function stubResendProxy(): {
  restore: () => void;
  capturedRequests: Array<{ url: string; body: Record<string, unknown> }>;
} {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.RESEND_API_KEY;
  // Direct Resend API path (works on any host); the connector path is used only when no key is set.
  process.env.RESEND_API_KEY = "re_test_placeholder";
  const capturedRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/proxy/emails") || url.startsWith("https://api.resend.com/emails")) {
      capturedRequests.push({
        url,
        body: JSON.parse(typeof init?.body === "string" ? init.body : "{}"),
      });
      return new Response(JSON.stringify({ id: "mock-resend-id" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;
  return {
    restore: () => {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = originalKey;
    },
    capturedRequests,
  };
}

function withEnv(key: string, value: string | undefined, fn: () => Promise<void>): Promise<void> {
  const original = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  return fn().finally(() => {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  });
}

// These tests exercise only the "no email on file" guard, which must throw
// so the notification outbox in payment-reconciliation.ts leaves the row
// pending for retry instead of marking it delivered. The success path
// (actually calling Resend) is exercised through the injectable notifier in
// payment-reconciliation.test.ts for the outbox's own retry/starvation
// behavior, and below for the real configured-sender HTTP path.
describe("Buyer payment notifications", { concurrency: 1 }, () => {
  it("refuses to silently succeed when the Learning Pass buyer has no email on file", async () => {
    const userId = await createTestUser("lp-no-email", null);
    const orderId = `LP-notify-test-${crypto.randomUUID()}`;
    await db.insert(learningPassPaymentsTable).values({
      orderId,
      userId,
      amount: LEARNING_PASS_AMOUNT,
      currency: "IDR",
      status: "paid",
    });

    await assert.rejects(() => notifyLearningPassPaymentSettled(orderId), /no verified email/);
  });

  it("refuses to silently succeed when the workshop buyer has no email on file", async () => {
    const userId = await createTestUser("ws-no-email", null);
    const workshop = await createTestWorkshop();
    const orderId = `WS-notify-test-${crypto.randomUUID()}`;
    await db.insert(workshopPaymentsTable).values({
      orderId,
      workshopId: workshop.id,
      userId,
      standardAmount: workshop.price,
      discountAmount: 0,
      amount: workshop.price,
      currency: "IDR",
      status: "paid",
    });

    await assert.rejects(() => notifyWorkshopPaymentSettled(orderId), /no verified email/);
  });
});

describe("Buyer payment notifications - configured sender path", { concurrency: 1 }, () => {
  it("sends the Learning Pass confirmation through Resend once RESEND_FROM_EMAIL is configured", async () => {
    const userId = await createTestUser("lp-configured-sender", "buyer-lp@example.test");
    const orderId = `LP-notify-test-${crypto.randomUUID()}`;
    await db.insert(learningPassPaymentsTable).values({
      orderId,
      userId,
      amount: LEARNING_PASS_AMOUNT,
      currency: "IDR",
      status: "paid",
    });

    const stub = stubResendProxy();
    try {
      await withEnv(
        "RESEND_FROM_EMAIL",
        "Knowledge Membership Platform <notifikasi@example.test>",
        () =>
          notifyLearningPassPaymentSettled(orderId),
      );
    } finally {
      stub.restore();
    }

    assert.equal(stub.capturedRequests.length, 1, "should call the Resend proxy exactly once");
    const [request] = stub.capturedRequests;
    assert.equal(request.body.from, `${site.name} <notifikasi@example.test>`);
    assert.equal(request.body.to, "buyer-lp@example.test");
    assert.match(String(request.body.subject), /Learning Pass/);
    assert.match(String(request.body.html), new RegExp(orderId));
  });

  it("sends the workshop confirmation through Resend once RESEND_FROM_EMAIL is configured", async () => {
    const userId = await createTestUser("ws-configured-sender", "buyer-ws@example.test");
    const workshop = await createTestWorkshop();
    const orderId = `WS-notify-test-${crypto.randomUUID()}`;
    await db.insert(workshopPaymentsTable).values({
      orderId,
      workshopId: workshop.id,
      userId,
      standardAmount: workshop.price,
      discountAmount: 0,
      amount: workshop.price,
      currency: "IDR",
      status: "paid",
    });

    const stub = stubResendProxy();
    try {
      await withEnv("RESEND_FROM_EMAIL", "notifikasi@example.test", () =>
        notifyWorkshopPaymentSettled(orderId),
      );
    } finally {
      stub.restore();
    }

    assert.equal(stub.capturedRequests.length, 1, "should call the Resend proxy exactly once");
    const [request] = stub.capturedRequests;
    assert.equal(request.body.from, `${site.name} <notifikasi@example.test>`);
    assert.equal(request.body.to, "buyer-ws@example.test");
    assert.match(String(request.body.subject), new RegExp(workshop.title));
  });

  it("sends a paid workshop registration notification to the configured content admins", async () => {
    const userId = await createTestUser("ws-admin-notification", "buyer-admin@example.test");
    const workshop = await createTestWorkshop();
    const orderId = `WS-notify-test-${crypto.randomUUID()}`;
    await db.insert(workshopPaymentsTable).values({
      orderId,
      workshopId: workshop.id,
      userId,
      standardAmount: workshop.price,
      discountAmount: 0,
      amount: workshop.price,
      currency: "IDR",
      status: "paid",
      providerTransactionId: "midtrans-transaction-123",
    });

    const stub = stubResendProxy();
    try {
      await withEnv("RESEND_FROM_EMAIL", "notifikasi@example.test", async () =>
        withEnv(
          "LEARNING_CONTENT_ADMIN_EMAILS",
          "First-Admin@example.test, second-admin@example.test",
          () => notifyWorkshopPaymentAdmin(orderId),
        ),
      );
    } finally {
      stub.restore();
    }

    assert.equal(stub.capturedRequests.length, 1, "should call the Resend proxy exactly once");
    const [request] = stub.capturedRequests;
    assert.deepEqual(request.body.to, ["first-admin@example.test", "second-admin@example.test"]);
    assert.match(String(request.body.subject), new RegExp(workshop.title));
    assert.match(String(request.body.html), /buyer-admin@example\.test/);
    assert.match(String(request.body.html), /midtrans-transaction-123/);
  });

  it("refuses to send an admin notification when no admin recipient is configured", async () => {
    const userId = await createTestUser("ws-admin-no-recipient", "buyer-admin-none@example.test");
    const workshop = await createTestWorkshop();
    const orderId = `WS-notify-test-${crypto.randomUUID()}`;
    await db.insert(workshopPaymentsTable).values({
      orderId,
      workshopId: workshop.id,
      userId,
      standardAmount: workshop.price,
      discountAmount: 0,
      amount: workshop.price,
      currency: "IDR",
      status: "paid",
    });

    await withEnv("LEARNING_CONTENT_ADMIN_EMAILS", undefined, () =>
      assert.rejects(
        () => notifyWorkshopPaymentAdmin(orderId),
        /LEARNING_CONTENT_ADMIN_EMAILS has no recipients/,
      ),
    );
  });

  it("fails before reaching Resend when RESEND_FROM_EMAIL is not configured", async () => {
    const userId = await createTestUser("lp-no-sender", "buyer-no-sender@example.test");
    const orderId = `LP-notify-test-${crypto.randomUUID()}`;
    await db.insert(learningPassPaymentsTable).values({
      orderId,
      userId,
      amount: LEARNING_PASS_AMOUNT,
      currency: "IDR",
      status: "paid",
    });

    const stub = stubResendProxy();
    try {
      await withEnv("RESEND_FROM_EMAIL", undefined, () =>
        assert.rejects(() => notifyLearningPassPaymentSettled(orderId), /RESEND_FROM_EMAIL is not set/),
      );
    } finally {
      stub.restore();
    }

    assert.equal(
      stub.capturedRequests.length,
      0,
      "must not call Resend at all when no sender is configured",
    );
  });
});
