import { db, pool, usersTable } from "@workspace/db";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";

import { resolveLocalUser } from "./clerkAuthMiddleware";

const testUsers = new Set<string>();

function testUserId(label: string): string {
  const id = `clerk-auth-test-${label}-${crypto.randomUUID()}`;
  testUsers.add(id);
  return id;
}

async function userRow(id: string) {
  const [row] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  return row;
}

before(async () => {
  await pool.query("select 1");
});

after(async () => {
  for (const id of testUsers) {
    await db.delete(usersTable).where(eq(usersTable.id, id));
  }
  await pool.end();
});

describe("resolveLocalUser", { concurrency: 1 }, () => {
  it("captures the verified Clerk email when provisioning a brand new account", async () => {
    const userId = testUserId("new-account");
    const dbUser = await resolveLocalUser(userId, "clerk-user-1", async (clerkUserId) => {
      assert.equal(clerkUserId, "clerk-user-1");
      return "buyer@example.test";
    });

    assert.equal(dbUser?.email, "buyer@example.test");
    assert.equal((await userRow(userId))?.email, "buyer@example.test");
  });

  it("still provisions an account when the Clerk email lookup fails or finds nothing", async () => {
    const userId = testUserId("no-email-yet");
    const dbUser = await resolveLocalUser(userId, "clerk-user-2", async () => undefined);

    assert.ok(dbUser);
    assert.equal(dbUser?.email, null);
  });

  it("backfills a missing email on an account provisioned before email capture existed", async () => {
    const userId = testUserId("backfill");
    await db.insert(usersTable).values({ id: userId });
    assert.equal((await userRow(userId))?.email, null);

    const dbUser = await resolveLocalUser(userId, "clerk-user-3", async () => "backfilled@example.test");

    assert.equal(dbUser?.email, "backfilled@example.test");
    assert.equal((await userRow(userId))?.email, "backfilled@example.test");
  });

  it("never re-fetches Clerk for an account that already has an email on file", async () => {
    const userId = testUserId("already-has-email");
    await db.insert(usersTable).values({ id: userId, email: "existing@example.test" });

    const dbUser = await resolveLocalUser(userId, "clerk-user-4", async () => {
      throw new Error("should not fetch Clerk when the email is already on file");
    });

    assert.equal(dbUser?.email, "existing@example.test");
  });
});
