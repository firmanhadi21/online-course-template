import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { clerkClient } from "@clerk/express";
import { and, eq, inArray } from "drizzle-orm";
import {
  db, pool, usersTable, lifetimeEntitlementsTable as passes,
  memberMessagesTable as messages, memberMessageDeliveriesTable as deliveries,
} from "@workspace/db";
import {
  queueMemberMessage, deliverMemberMessages, listMemberMessages,
  memberMessageHtml, membershipMessagesEnabled,
} from "./member-messages";
import { m } from "./i18n";

const run = randomUUID();
const admin = `member-admin-${run}`;
const learner = `member-learner-${run}`;
const active = `member-active-${run}`;
const revoked = `member-revoked-${run}`;
const disabled = `member-disabled-${run}`;
const ids = [admin, learner, active, revoked, disabled];
const campaignIds: string[] = [];
const previousUrl = process.env.LEARNING_PASS_PUBLIC_URL;
const previousAdminEmails = process.env.PLATFORM_ADMIN_EMAILS;
const getUserList = clerkClient.users.getUserList;
before(async () => {
  process.env.LEARNING_PASS_PUBLIC_URL = "https://example.test";
  delete process.env.PLATFORM_ADMIN_EMAILS;
  clerkClient.users.getUserList = (async () => ({ data: [], totalCount: 0 })) as unknown as typeof getUserList;
  await db.insert(usersTable).values(ids.map((id) => ({
    id, email: `${id}@example.test`, role: id === admin ? "admin" : "learner",
    disabledAt: id === disabled ? new Date() : null,
  })));
  await db.insert(passes).values([
    { userId: active, status: "active" }, { userId: revoked, status: "revoked" },
    { userId: disabled, status: "active" },
  ]);
});
after(async () => {
  if (campaignIds.length) await db.delete(messages).where(inArray(messages.id, campaignIds));
  await db.delete(usersTable).where(inArray(usersTable.id, ids));
  clerkClient.users.getUserList = getUserList;
  if (previousUrl === undefined) delete process.env.LEARNING_PASS_PUBLIC_URL;
  else process.env.LEARNING_PASS_PUBLIC_URL = previousUrl;
  if (previousAdminEmails === undefined) delete process.env.PLATFORM_ADMIN_EMAILS;
  else process.env.PLATFORM_ADMIN_EMAILS = previousAdminEmails;
  await pool.end();
});

const input = () => ({ requestId: randomUUID(), subject: "Pesan anggota", body: "Halo\n<script>alert(1)</script>" });
function recipient(metadata: unknown = {}, email = "member@example.test") {
  return {
    emailAddresses: [{ id: "email-1", emailAddress: email, verification: { status: "verified" } }],
    primaryEmailAddressId: "email-1", unsafeMetadata: metadata,
  };
}
async function campaign() {
  const data = input(); campaignIds.push(data.requestId);
  await queueMemberMessage(admin, data);
  // Worker tests deliberately scope to the fixture member, never real users.
  return data;
}
async function row(messageId: string) {
  const [value] = await db.select().from(deliveries).where(and(eq(deliveries.messageId, messageId), eq(deliveries.userId, active)));
  return value!;
}
const options = (id: string) => ({ onlyMessageId: id, onlyUserIds: [active], ignoreBackoff: true, loadRecipient: async () => recipient() });

it("snapshots active enabled members and deduplicates repeated submissions", async () => {
  const data = await campaign();
  const rows = await db.select().from(deliveries).where(eq(deliveries.messageId, data.requestId));
  assert.ok(rows.some((r) => r.userId === active));
  for (const userId of [learner, revoked, disabled]) assert.ok(!rows.some((r) => r.userId === userId));
  const receipts = await Promise.all([queueMemberMessage(admin, data), queueMemberMessage(admin, data)]);
  assert.equal(receipts[0].recipients, rows.length);
  assert.equal((await db.select().from(deliveries).where(eq(deliveries.messageId, data.requestId))).length, rows.length);
  await assert.rejects(queueMemberMessage(admin, { ...data, body: "changed" }), { message: m("messages.requestIdUsed") });
  await assert.rejects(queueMemberMessage(learner, input()), { message: m("messages.adminRequired") });
  await assert.rejects(queueMemberMessage(admin, { ...input(), subject: " \n " }), { message: m("messages.invalidDraft") });
});

it("escapes message HTML and supplies a notification opt-out link", () => {
  const html = memberMessageHtml("<b>Subject</b>", "<script>x</script>\nNext");
  assert.ok(html.includes("&lt;script&gt;x&lt;/script&gt;<br>Next"));
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("https://example.test/profile/notifications"));
  assert.equal(membershipMessagesEnabled({ notificationPreferences: { membershipMessages: false } }), false);
  assert.equal(membershipMessagesEnabled({ notificationPreferences: { courseUpdates: false } }), true);
});

it("commits dispatch intent before sending, retries with identical payload/key, and never resends success", async () => {
  const data = await campaign();
  const calls: unknown[] = [];
  const first = await deliverMemberMessages({
    ...options(data.requestId),
    notify: async (mail) => { calls.push(mail); assert.ok((await row(data.requestId)).firstSendAttemptAt); throw new Error("provider timeout"); },
  });
  assert.equal(first.failed, 1);
  const initial = (await row(data.requestId)).firstSendAttemptAt!.getTime();
  const notify = async (mail: unknown) => { calls.push(mail); };
  const retried = await Promise.all([
    deliverMemberMessages({ ...options(data.requestId), notify }),
    deliverMemberMessages({ ...options(data.requestId), notify }),
  ]);
  assert.equal(retried.reduce((sum, r) => sum + r.sent, 0), 1);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal((await row(data.requestId)).firstSendAttemptAt!.getTime(), initial);
  await deliverMemberMessages({ ...options(data.requestId), notify });
  assert.equal(calls.length, 2);
});

it("suppresses opted-out members, changed addresses, revoked passes, and unverified mail", async () => {
  for (const mode of ["optout", "changed", "revoked", "unverified"]) {
    const data = await campaign();
    if (mode === "changed") await db.update(deliveries).set({ recipientEmail: "old@example.test", firstSendAttemptAt: new Date() }).where(and(eq(deliveries.messageId, data.requestId), eq(deliveries.userId, active)));
    if (mode === "revoked") await db.update(passes).set({ status: "revoked" }).where(eq(passes.userId, active));
    let sent = 0;
    const summary = await deliverMemberMessages({
      ...options(data.requestId),
      loadRecipient: async () => mode === "unverified" ? { ...recipient(), emailAddresses: [] }
        : recipient(mode === "optout" ? { notificationPreferences: { membershipMessages: false } } : {}),
      notify: async () => { sent++; },
    });
    assert.equal(summary.suppressed, 1, mode);
    assert.equal(sent, 0);
    assert.ok((await row(data.requestId)).suppressedAt);
    await db.update(passes).set({ status: "active" }).where(eq(passes.userId, active));
  }
});

it("blocks uncertain deliveries after the provider deadline and reports history counts", async () => {
  const data = await campaign();
  await db.update(deliveries).set({
    firstSendAttemptAt: new Date(Date.now() - 24 * 3600_000), recipientEmail: "member@example.test", lastError: "uncertain",
  }).where(and(eq(deliveries.messageId, data.requestId), eq(deliveries.userId, active)));
  let sent = 0;
  await deliverMemberMessages({ ...options(data.requestId), notify: async () => { sent++; } });
  assert.equal(sent, 0);
  const item = (await listMemberMessages()).items.find((r) => r.id === data.requestId)!;
  assert.equal(item.blocked, 1);
  assert.equal(item.sent, 0);
  assert.equal(item.pending + item.failed + item.suppressed + item.blocked + item.sent, item.recipients);
});
