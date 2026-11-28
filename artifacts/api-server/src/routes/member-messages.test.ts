import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { after, before, it } from "node:test";
import { clerkClient, type ExpressRequestWithAuth } from "@clerk/express";
import { SendMemberMessageResponse, ListMemberMessagesResponse, SendMemberMessageTestResponse } from "@workspace/api-zod";
import { db, pool, usersTable, lifetimeEntitlementsTable, memberMessagesTable, memberMessageDeliveriesTable } from "@workspace/db";
import { inArray, eq, sql } from "drizzle-orm";
import express from "express";
import { site } from "@workspace/site-config";
import router from "./member-messages";
import { memberMessageHtml } from "../lib/member-messages";
import { m } from "../lib/i18n";

const admin = `member-route-admin-${randomUUID()}`;
const learner = `member-route-learner-${randomUUID()}`;
const messageIds: string[] = [];
const oldUrl = process.env.LEARNING_PASS_PUBLIC_URL;
const oldSender = process.env.RESEND_FROM_EMAIL;
const oldApiKey = process.env.RESEND_API_KEY;
const oldEnv = process.env.NODE_ENV;
const oldAdminEmails = process.env.PLATFORM_ADMIN_EMAILS;
const originalGetUser = clerkClient.users.getUser;
const originalGetUserList = clerkClient.users.getUserList;

before(async () => {
  process.env.LEARNING_PASS_PUBLIC_URL = "https://example.test";
  process.env.RESEND_FROM_EMAIL = "no-send@example.test";
  // Send straight to the (stubbed) Resend API instead of Replit's connector, which only exists inside a Repl.
  process.env.RESEND_API_KEY = "re_test_placeholder";
  delete process.env.PLATFORM_ADMIN_EMAILS;
  clerkClient.users.getUser = (async (id: string) => ({
    id, primaryEmailAddressId: `email-${id}`,
    emailAddresses: [{ id: `email-${id}`, emailAddress: `${id}@example.test`, verification: { status: "verified" } }],
  })) as typeof clerkClient.users.getUser;
  clerkClient.users.getUserList = (async () => ({ data: [], totalCount: 0 })) as unknown as typeof clerkClient.users.getUserList;
  await db.insert(usersTable).values([
    { id: admin, role: "admin", email: `${admin}@example.test` },
    { id: learner, role: "learner", email: `${learner}@example.test` },
  ]);
  await db.insert(lifetimeEntitlementsTable).values({ userId: learner, status: "active" });
});
after(async () => {
  if (messageIds.length) await db.delete(memberMessagesTable).where(inArray(memberMessagesTable.id, messageIds));
  await db.delete(usersTable).where(inArray(usersTable.id, [admin, learner]));
  if (oldUrl === undefined) delete process.env.LEARNING_PASS_PUBLIC_URL; else process.env.LEARNING_PASS_PUBLIC_URL = oldUrl;
  if (oldSender === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldSender;
  if (oldApiKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldApiKey;
  if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv;
  if (oldAdminEmails === undefined) delete process.env.PLATFORM_ADMIN_EMAILS; else process.env.PLATFORM_ADMIN_EMAILS = oldAdminEmails;
  clerkClient.users.getUser = originalGetUser;
  clerkClient.users.getUserList = originalGetUserList;
  await pool.end();
});

async function withServer(run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.header("x-test-user");
    const fakeAuth = {
      userId: userId ?? null, sessionClaims: userId ? { userId } : null,
      sessionId: userId ? `session-${userId}` : null, sessionStatus: userId ? "active" : null,
      actor: null, tokenType: "session_token", orgId: null, orgRole: null, orgSlug: null,
      orgPermissions: null, factorVerificationAge: null, isAuthenticated: Boolean(userId),
      getToken: async () => null, has: () => false, debug: () => ({}),
    };
    (req as ExpressRequestWithAuth).auth = Object.assign(
      () => fakeAuth as ReturnType<ExpressRequestWithAuth["auth"]>,
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { log: { info() {}, warn() {}, error() {} } });
    next();
  });
  app.use(router);
  const server = http.createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close(); await once(server, "close");
  }
}

it("requires admin and production, queues exactly once for repeated request ID", async () => {
  await withServer(async (base) => {
    const path = `${base}/admin/member-messages`;
    const requestId = randomUUID(); messageIds.push(requestId);
    const data = { requestId, subject: "Informasi anggota", body: "Pesan untuk anggota" };
    const post = (userId?: string, payload = data) => fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(userId ? { "x-test-user": userId } : {}) },
      body: JSON.stringify(payload),
    });
    assert.equal((await post()).status, 401);
    assert.equal((await post(learner)).status, 403);
    assert.equal((await fetch(path, { headers: { "x-test-user": learner } })).status, 403);
    process.env.NODE_ENV = "development";
    assert.equal((await post(admin)).status, 503);
    assert.equal((await db.select().from(memberMessagesTable).where(eq(memberMessagesTable.id, requestId))).length, 0);
    process.env.NODE_ENV = "production";
    const first = await post(admin);
    assert.equal(first.status, 202);
    const receipt = SendMemberMessageResponse.parse(await first.json());
    assert.equal(receipt.id, requestId);
    assert.ok(receipt.recipients >= 1);
    assert.deepEqual(await (await post(admin)).json(), receipt);
    assert.equal((await post(admin, { ...data, body: "Different message" })).status, 409);
    const list = await fetch(path, { headers: { "x-test-user": admin } });
    assert.equal(list.status, 200);
    const overview = ListMemberMessagesResponse.parse(await list.json());
    assert.ok(overview.items.some((item) => item.id === requestId));
  });
});

it("sends the draft only to the current verified admin, never queues a campaign or bulk history", async () => {
  const realFetch = globalThis.fetch;
  const getUser = clerkClient.users.getUser;
  const emails: { from: string; to: string; subject: string; html: string }[] = [];
  let providerStatus = 200;
  let verified = true;
  let banned = false;
  let locked = false;
  clerkClient.users.getUser = (async (id: string) => ({
    id, primaryEmailAddressId: "current-primary",
    emailAddresses: [
      { id: "current-primary", emailAddress: "current-admin@example.test", verification: { status: verified ? "verified" : "unverified" } },
      { id: "secondary", emailAddress: "secondary@example.test", verification: { status: "verified" } },
    ],
    banned, locked,
  })) as typeof clerkClient.users.getUser;
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    assert.ok(url.endsWith("/emails"), "Only the shared email provider may be called");
    emails.push(JSON.parse(String(init?.body)));
    assert.match(new Headers(init?.headers).get("Idempotency-Key") ?? "", /^member-message-test-/);
    return new Response("{}", { status: providerStatus });
  }) as typeof fetch;
  const counts = async () => ({
    messages: await db.select({ count: sql<number>`count(*)::int` }).from(memberMessagesTable),
    deliveries: await db.select({ count: sql<number>`count(*)::int` }).from(memberMessageDeliveriesTable),
  });
  const beforeCounts = await counts();
  try {
    await withServer(async (base) => {
      const draft = { subject: '  Uji <judul> & "kutip"  ', body: "  Baris <script>alert('x')</script>\nBaris & kedua  " };
      const post = (userId?: string, payload: unknown = draft) => realFetch(`${base}/admin/member-messages/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(userId ? { "x-test-user": userId } : {}) },
        body: JSON.stringify(payload),
      });
      assert.equal((await post()).status, 401);
      assert.equal((await post(learner)).status, 403);
      process.env.NODE_ENV = "development";
      assert.equal((await post(admin)).status, 503);
      process.env.NODE_ENV = "production";
      delete process.env.RESEND_FROM_EMAIL;
      assert.equal((await post(admin)).status, 503);
      process.env.RESEND_FROM_EMAIL = "no-send@example.test";
      for (const invalid of [
        { ...draft, subject: " " }, { ...draft, body: "\n " }, { ...draft, subject: "a\nb" },
        { ...draft, subject: "x".repeat(201) }, { ...draft, body: "x".repeat(20001) }, { subject: "Missing body" },
      ]) assert.equal((await post(admin, invalid)).status, 400);
      verified = false;
      assert.equal((await post(admin)).status, 403, "Verified secondary email must not replace unverified primary");
      verified = true; banned = true;
      assert.equal((await post(admin)).status, 403);
      banned = false; locked = true;
      assert.equal((await post(admin)).status, 403);
      locked = false;
      assert.equal(emails.length, 0);
      // A supplied target must be rejected, never delivered to.
      assert.equal((await post(admin, { ...draft, to: "another@example.test" })).status, 400);
      // Self-tests do not require membership (the admin has no pass).
      const response = await post(admin);
      assert.equal(response.status, 200);
      assert.deepEqual(SendMemberMessageTestResponse.parse(await response.json()), { recipientEmail: "current-admin@example.test" });
      assert.deepEqual(emails[0], {
        from: `${site.name} <no-send@example.test>`, to: "current-admin@example.test",
        subject: draft.subject.trim(), html: memberMessageHtml(draft.subject.trim(), draft.body.trim()),
      });
      assert.ok(emails[0].html.includes("&lt;script&gt;"));
      assert.ok(!emails[0].html.includes("<script>"));
      assert.ok(emails[0].html.includes("<br>"));
      providerStatus = 503;
      const failed = await post(admin);
      assert.equal(failed.status, 502);
      assert.deepEqual(await failed.json(), { error: m("messages.testSendFailed") });
      assert.equal(emails.length, 2, "Failures are not automatically retried");
      assert.deepEqual(await counts(), beforeCounts);
    });
  } finally {
    globalThis.fetch = realFetch;
    clerkClient.users.getUser = getUser;
  }
});
