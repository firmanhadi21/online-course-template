import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { after, before, describe, it } from "node:test";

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
import { eq } from "drizzle-orm";

import app from "../app";
import { reserveLearningPassCheckout } from "../lib/learning-pass-payments";
import { LEARNING_PASS_AMOUNT, quoteLearningPass } from "../lib/midtrans";
import { reserveWorkshopCheckout } from "../lib/workshop-payments";

// This suite exercises POST /api/payments/midtrans/notifications end to end --
// the actual HTTP route, not the internal apply* helpers already unit-tested in
// learning-pass-payments.test.ts / workshop-payments.test.ts. It confirms only a
// correctly signed, amount-matching notification can ever mark a payment paid,
// for both the LP- (Learning Pass) and WS- (workshop) order prefixes that share
// this single webhook.

const testUsers = new Set<string>();
const testWorkshops = new Set<string>();

async function createTestUser(label: string): Promise<string> {
  const userId = `payments-route-test-${label}-${crypto.randomUUID()}`;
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
      slug: `workshop-payments-route-${id}`,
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

function signNotification(
  orderId: string,
  statusCode: string,
  grossAmount: string,
): string {
  // Mirrors verifiesMidtransNotification in ../lib/midtrans.ts: Midtrans (and
  // this test, standing in for it) signs with a server key neither the buyer
  // nor an attacker has access to.
  return createHash("sha512")
    .update(`${orderId}${statusCode}${grossAmount}${process.env.MIDTRANS_SERVER_KEY}`)
    .digest("hex");
}

type ProviderResponse = { status: number; body: unknown };
const providerResponses = new Map<string, ProviderResponse>();
const originalFetch = globalThis.fetch;

function mockProviderStatus(orderId: string, response: ProviderResponse): void {
  providerResponses.set(orderId, response);
}

async function withServer<T>(run: (baseUrl: string) => Promise<T>): Promise<T> {
  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function postNotification(
  baseUrl: string,
  body: Record<string, unknown>,
): Promise<number> {
  // Uses the real fetch (not the mocked globalThis.fetch below) since this call
  // hits our own test server, not the simulated Midtrans core API.
  const response = await originalFetch(
    `${baseUrl}/api/payments/midtrans/notifications`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return response.status;
}

async function workshopPaymentStatus(orderId: string): Promise<string | undefined> {
  const [payment] = await db
    .select({ status: workshopPaymentsTable.status })
    .from(workshopPaymentsTable)
    .where(eq(workshopPaymentsTable.orderId, orderId))
    .limit(1);
  return payment?.status;
}

async function learningPassPaymentStatus(orderId: string): Promise<string | undefined> {
  const [payment] = await db
    .select({ status: learningPassPaymentsTable.status })
    .from(learningPassPaymentsTable)
    .where(eq(learningPassPaymentsTable.orderId, orderId))
    .limit(1);
  return payment?.status;
}

async function entitlementStatus(userId: string): Promise<string | undefined> {
  const [entitlement] = await db
    .select({ status: lifetimeEntitlementsTable.status })
    .from(lifetimeEntitlementsTable)
    .where(eq(lifetimeEntitlementsTable.userId, userId))
    .limit(1);
  return entitlement?.status;
}

before(async () => {
  await pool.query("select 1");
  // Stand in for Midtrans's core API: the route cross-checks every notification
  // against a live status fetch before trusting it, so the test controls what
  // that "live" answer says per order id.
  globalThis.fetch = (async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const match = url.match(/\/v2\/([^/]+)\/status$/);
    if (!match) {
      throw new Error(`Unexpected fetch call in payments.test.ts: ${url}`);
    }
    const orderId = decodeURIComponent(match[1]);
    const mocked = providerResponses.get(orderId);
    if (!mocked) {
      return new Response(JSON.stringify({ status_message: "Transaction not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify(mocked.body), {
      status: mocked.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = originalFetch;
  for (const userId of testUsers) {
    await db.delete(usersTable).where(eq(usersTable.id, userId));
  }
  for (const workshopId of testWorkshops) {
    await db.delete(workshopsTable).where(eq(workshopsTable.id, workshopId));
  }
  await pool.end();
});

describe("POST /api/payments/midtrans/notifications", { concurrency: 1 }, () => {
  describe("workshop (WS-) orders", () => {
    it("accepts a correctly signed, amount-matching notification and marks the workshop paid", async () => {
      const userId = await createTestUser("ws-valid");
      const workshop = await createTestWorkshop();
      const reservation = await reserveWorkshopCheckout({
        userId,
        workshop,
        hasLearningPass: false,
      });
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${reservation.price.amount}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          signature_key: signNotification(reservation.orderId, "200", grossAmount),
        }),
      );

      assert.equal(status, 200);
      assert.equal(await workshopPaymentStatus(reservation.orderId), "paid");
    });

    it("rejects a forged signature and never marks the workshop paid", async () => {
      const userId = await createTestUser("ws-forged-signature");
      const workshop = await createTestWorkshop();
      const reservation = await reserveWorkshopCheckout({
        userId,
        workshop,
        hasLearningPass: false,
      });
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${reservation.price.amount}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      // A real signature has 128 hex characters (SHA-512); this forgery is the
      // same shape but was never produced with the Midtrans server key.
      const forgedSignature = "a".repeat(128);

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          signature_key: forgedSignature,
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await workshopPaymentStatus(reservation.orderId), "paid");
    });

    it("rejects a notification with no signature at all", async () => {
      const userId = await createTestUser("ws-missing-signature");
      const workshop = await createTestWorkshop();
      const reservation = await reserveWorkshopCheckout({
        userId,
        workshop,
        hasLearningPass: false,
      });
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${reservation.price.amount}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          // signature_key intentionally omitted
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await workshopPaymentStatus(reservation.orderId), "paid");
    });

    it("rejects a signed notification whose claimed amount disagrees with Midtrans's live status", async () => {
      const userId = await createTestUser("ws-amount-mismatch");
      const workshop = await createTestWorkshop();
      const reservation = await reserveWorkshopCheckout({
        userId,
        workshop,
        hasLearningPass: false,
      });
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      // The notification is internally self-consistent (its signature matches
      // its own claimed fields), but it under-reports the amount relative to
      // what Midtrans's live status endpoint says was actually paid -- the
      // route must not trust the notification body alone.
      const claimedAmount = "1.00";
      const realAmount = `${reservation.price.amount}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: realAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: claimedAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          signature_key: signNotification(reservation.orderId, "200", claimedAmount),
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await workshopPaymentStatus(reservation.orderId), "paid");
    });

    it("rejects a correctly signed notification for an order id that does not exist", async () => {
      const unknownOrderId = `WS-${crypto.randomUUID()}`;
      const grossAmount = "100000.00";
      mockProviderStatus(unknownOrderId, {
        status: 200,
        body: {
          order_id: unknownOrderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${unknownOrderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: unknownOrderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${unknownOrderId}`,
          signature_key: signNotification(unknownOrderId, "200", grossAmount),
        }),
      );

      assert.equal(status, 404);
    });
  });

  describe("Learning Pass (LP-) orders", () => {
    it("accepts a correctly signed, amount-matching notification and activates access", async () => {
      const userId = await createTestUser("lp-valid");
      const reservation = await reserveLearningPassCheckout(userId);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${LEARNING_PASS_AMOUNT}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          signature_key: signNotification(reservation.orderId, "200", grossAmount),
        }),
      );

      assert.equal(status, 200);
      assert.equal(await learningPassPaymentStatus(reservation.orderId), "paid");
      assert.equal(await entitlementStatus(userId), "active");
    });

    it("accepts a signed notification for the stored discounted amount", async () => {
      const userId = await createTestUser("lp-discount-valid");
      const quote = quoteLearningPass("welcome50");
      assert.ok(quote);
      const reservation = await reserveLearningPassCheckout(userId, quote);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = "74500.00";
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          signature_key: signNotification(reservation.orderId, "200", grossAmount),
        }),
      );

      assert.equal(status, 200);
      assert.equal(await learningPassPaymentStatus(reservation.orderId), "paid");
      assert.equal(await entitlementStatus(userId), "active");
    });

    it("rejects a valid signed notification whose amount differs from the stored order", async () => {
      const userId = await createTestUser("lp-stored-amount-mismatch");
      const quote = quoteLearningPass("WELCOME50");
      assert.ok(quote);
      const reservation = await reserveLearningPassCheckout(userId, quote);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${LEARNING_PASS_AMOUNT}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          signature_key: signNotification(reservation.orderId, "200", grossAmount),
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await learningPassPaymentStatus(reservation.orderId), "paid");
      assert.notEqual(await entitlementStatus(userId), "active");
    });

    it("rejects a forged signature and never activates access", async () => {
      const userId = await createTestUser("lp-forged-signature");
      const reservation = await reserveLearningPassCheckout(userId);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${LEARNING_PASS_AMOUNT}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          signature_key: "b".repeat(128),
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await learningPassPaymentStatus(reservation.orderId), "paid");
      assert.notEqual(await entitlementStatus(userId), "active");
    });

    it("rejects a notification with no signature at all", async () => {
      const userId = await createTestUser("lp-missing-signature");
      const reservation = await reserveLearningPassCheckout(userId);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const grossAmount = `${LEARNING_PASS_AMOUNT}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          // signature_key intentionally omitted
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await learningPassPaymentStatus(reservation.orderId), "paid");
      assert.notEqual(await entitlementStatus(userId), "active");
    });

    it("rejects a signed notification whose claimed amount disagrees with Midtrans's live status", async () => {
      const userId = await createTestUser("lp-amount-mismatch");
      const reservation = await reserveLearningPassCheckout(userId);
      assert.equal(reservation.kind, "created");
      if (reservation.kind !== "created") return;

      const claimedAmount = "1.00";
      const realAmount = `${LEARNING_PASS_AMOUNT}.00`;
      mockProviderStatus(reservation.orderId, {
        status: 200,
        body: {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: realAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: reservation.orderId,
          status_code: "200",
          gross_amount: claimedAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${reservation.orderId}`,
          signature_key: signNotification(reservation.orderId, "200", claimedAmount),
        }),
      );

      assert.equal(status, 400);
      assert.notEqual(await learningPassPaymentStatus(reservation.orderId), "paid");
      assert.notEqual(await entitlementStatus(userId), "active");
    });

    it("rejects a correctly signed notification for an order id that does not exist", async () => {
      const unknownOrderId = `LP-${crypto.randomUUID()}`;
      const grossAmount = `${LEARNING_PASS_AMOUNT}.00`;
      mockProviderStatus(unknownOrderId, {
        status: 200,
        body: {
          order_id: unknownOrderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${unknownOrderId}`,
        },
      });

      const status = await withServer((baseUrl) =>
        postNotification(baseUrl, {
          order_id: unknownOrderId,
          status_code: "200",
          gross_amount: grossAmount,
          transaction_status: "settlement",
          fraud_status: "accept",
          transaction_id: `txn-${unknownOrderId}`,
          signature_key: signNotification(unknownOrderId, "200", grossAmount),
        }),
      );

      assert.equal(status, 404);
    });
  });
});

describe("GET /api/config/features", { concurrency: 1 }, () => {
  async function getFeatures(): Promise<{ status: number; body: Record<string, unknown> }> {
    return withServer(async (baseUrl) => {
      const response = await originalFetch(`${baseUrl}/api/config/features`);
      return { status: response.status, body: (await response.json()) as Record<string, unknown> };
    });
  }

  it("reports payments on only while MIDTRANS_SERVER_KEY is set", async () => {
    const configured = await getFeatures();
    assert.equal(configured.status, 200);
    assert.deepEqual(Object.keys(configured.body).sort(), ["discord", "email", "payments"]);
    assert.equal(configured.body.payments, true);

    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    delete process.env.MIDTRANS_SERVER_KEY;
    try {
      assert.equal((await getFeatures()).body.payments, false);
    } finally {
      process.env.MIDTRANS_SERVER_KEY = serverKey;
    }
  });
});
