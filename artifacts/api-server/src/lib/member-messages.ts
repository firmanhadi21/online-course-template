import {
  db, usersTable, lifetimeEntitlementsTable as passes,
  memberMessagesTable as messages, memberMessageDeliveriesTable as deliveries,
} from "@workspace/db";
import { randomUUID } from "node:crypto";
import { clerkClient } from "@clerk/express";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getCurrentBootstrapAdminIds } from "../middlewares/clerkAuthMiddleware";
import { loadCourseAnnouncementRecipient, announcementErrorMessage, isSafeAnnouncementRetry } from "./course-announcements";
import { getVerifiedPrimaryEmail } from "./content-admin";
import { isEmailConfigured, sendEmail } from "./email";
import { logger } from "./logger";
import { m } from "./i18n";
import { site } from "@workspace/site-config";

export class MemberMessageError extends Error {
  constructor(readonly statusCode: number, message: string) { super(message); }
}

export function membershipMessagesEnabled(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return true;
  const preferences = (metadata as Record<string, unknown>).notificationPreferences;
  return !preferences || typeof preferences !== "object" || Array.isArray(preferences)
    || (preferences as Record<string, unknown>).membershipMessages !== false;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]!);
}

export function memberMessageHtml(subject: string, body: string): string {
  const base = process.env.LEARNING_PASS_PUBLIC_URL;
  if (!base) throw new Error("LEARNING_PASS_PUBLIC_URL is required");
  const url = new URL("/profile/notifications", base);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Public URL must use HTTPS without credentials");
  return `<h2>${escapeHtml(subject)}</h2><p>${escapeHtml(body).replace(/\r?\n/g, "<br>")}</p>` +
    `<hr><p style="color:#666;font-size:12px">${m("email.memberMessage.footer", { site: escapeHtml(site.name) })}` +
    `<a href="${escapeHtml(url.href)}">${m("email.memberMessage.manage")}</a>.</p>`;
}

const activeAudience = and(eq(passes.status, "active"), isNull(usersTable.disabledAt));
const pending = and(isNull(deliveries.sentAt), isNull(deliveries.suppressedAt));
const retrySafe = sql`((${deliveries.firstSendAttemptAt} is null and ${deliveries.recipientEmail} is null) or ${deliveries.firstSendAttemptAt} > now() - interval '23 hours')`;

export function memberMessageSendingEnabled() {
  if (process.env.NODE_ENV !== "production" || !isEmailConfigured()) return false;
  try { memberMessageHtml("", ""); return true; } catch { return false; }
}

function normalizeDraft(input: { subject: string; body: string }) {
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject || !body || input.subject.length > 200 || input.body.length > 20000 || /[\r\n]/.test(subject)) {
    throw new MemberMessageError(400, m("messages.invalidDraft"));
  }
  return { subject, body, html: memberMessageHtml(subject, body) };
}

export async function sendMemberMessageTest(actorId: string, clerkUserId: string, input: { subject: string; body: string }) {
  if (!memberMessageSendingEnabled()) {
    throw new MemberMessageError(503, m("messages.sendingUnavailable"));
  }
  const draft = normalizeDraft(input);
  return db.transaction(async (tx) => {
    // Coordinate with account/role changes just like campaign approval.
    await tx.execute(sql`select pg_advisory_xact_lock(205051045)`);
    const bootstrapIds = await getCurrentBootstrapAdminIds();
    const [actor] = await tx.select().from(usersTable).where(eq(usersTable.id, actorId)).for("share");
    if (!actor || actor.disabledAt || (actor.role !== "admin" && !bootstrapIds.has(actorId))) {
      throw new MemberMessageError(403, m("messages.adminRequired"));
    }
    // Use the authenticated Clerk identity, never a cached DB email or a supplied recipient.
    const recipient = await clerkClient.users.getUser(clerkUserId);
    const email = getVerifiedPrimaryEmail({
      ...recipient,
      emailAddresses: recipient.emailAddresses.filter((address) => address.id === recipient.primaryEmailAddressId),
    });
    if (!email || recipient.banned || recipient.locked) {
      throw new MemberMessageError(403, m("messages.adminEmailUnverified"));
    }
    try {
      await sendEmail({
        to: email, subject: draft.subject, html: draft.html,
        idempotencyKey: `member-message-test-${randomUUID()}`,
      });
    } catch {
      throw new MemberMessageError(502, m("messages.testSendFailed"));
    }
    return { recipientEmail: email };
  });
}

export async function queueMemberMessage(actorId: string, input: { requestId: string; subject: string; body: string }) {
  const { subject, body, html } = normalizeDraft(input);
  return db.transaction(async (tx) => {
    // Same authority lock as role changes: a demoted/disabled actor cannot queue a mailing.
    await tx.execute(sql`select pg_advisory_xact_lock(205051045)`);
    const bootstrapIds = await getCurrentBootstrapAdminIds();
    const [actor] = await tx.select().from(usersTable).where(eq(usersTable.id, actorId)).for("share");
    if (!actor || actor.disabledAt || (actor.role !== "admin" && !bootstrapIds.has(actorId))) {
      throw new MemberMessageError(403, m("messages.adminRequired"));
    }
    const [created] = await tx.insert(messages).values({
      id: input.requestId, actorUserId: actorId, subject, body, html,
    }).onConflictDoNothing().returning();
    if (!created) {
      const [existing] = await tx.select().from(messages).where(eq(messages.id, input.requestId));
      if (!existing || existing.actorUserId !== actorId || existing.subject !== subject || existing.body !== body) {
        throw new MemberMessageError(409, m("messages.requestIdUsed"));
      }
    } else {
      await tx.execute(sql`
        insert into ${deliveries} (message_id, user_id)
        select ${input.requestId}::uuid, ${usersTable.id}
        from ${usersTable} inner join ${passes} on ${passes.userId} = ${usersTable.id}
        where ${activeAudience}
      `);
      const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(deliveries).where(eq(deliveries.messageId, input.requestId));
      if (!count) throw new MemberMessageError(409, m("messages.noActiveMembers"));
    }
    const [{ recipients }] = await tx.select({ recipients: sql<number>`count(*)::int` }).from(deliveries).where(eq(deliveries.messageId, input.requestId));
    return { id: input.requestId, recipients };
  });
}

export async function listMemberMessages() {
  const [[{ audienceCount }], rows] = await Promise.all([
    db.select({ audienceCount: sql<number>`count(*)::int` }).from(usersTable)
      .innerJoin(passes, eq(passes.userId, usersTable.id)).where(activeAudience),
    db.select({
      id: messages.id, subject: messages.subject, body: messages.body, createdAt: messages.createdAt,
      recipients: sql<number>`count(${deliveries.userId})::int`,
      sent: sql<number>`count(*) filter (where ${deliveries.sentAt} is not null)::int`,
      suppressed: sql<number>`count(*) filter (where ${deliveries.suppressedAt} is not null)::int`,
      blocked: sql<number>`count(*) filter (where ${pending} and not ${retrySafe})::int`,
      failed: sql<number>`count(*) filter (where ${pending} and ${retrySafe} and ${deliveries.lastError} is not null)::int`,
      pending: sql<number>`count(${deliveries.userId}) filter (where ${pending} and ${retrySafe} and ${deliveries.lastError} is null)::int`,
    }).from(messages).leftJoin(deliveries, eq(deliveries.messageId, messages.id))
      .groupBy(messages.id).orderBy(desc(messages.createdAt), desc(messages.id)).limit(50),
  ]);
  return {
    audienceCount, sendingEnabled: memberMessageSendingEnabled(),
    items: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
  };
}

let inFlight = false;
export async function deliverMemberMessages(options: {
  onlyMessageId?: string;
  onlyUserIds?: string[];
  loadRecipient?: typeof loadCourseAnnouncementRecipient;
  notify?: typeof sendEmail;
  ignoreBackoff?: boolean;
} = {}) {
  if (inFlight) return { sent: 0, suppressed: 0, failed: 0 };
  inFlight = true;
  const result = { sent: 0, suppressed: 0, failed: 0 };
  try {
    const due = await db.select().from(deliveries).where(and(
      pending, retrySafe,
      options.onlyMessageId ? eq(deliveries.messageId, options.onlyMessageId) : undefined,
      options.onlyUserIds ? inArray(deliveries.userId, options.onlyUserIds) : undefined,
      options.ignoreBackoff ? undefined : sql`(${deliveries.attemptedAt} is null or ${deliveries.attemptedAt} < now() - interval '5 minutes')`,
    )).orderBy(sql`${deliveries.attemptedAt} nulls first`, asc(deliveries.messageId)).limit(20);
    for (const row of due) {
      await db.transaction(async (tx) => {
        // A separate advisory namespace from course announcements.
        const lock = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtext(${"member-message:" + row.messageId}), hashtext(${row.userId})) as acquired`);
        if (!lock.rows[0]?.acquired) return;
        const key = and(eq(deliveries.messageId, row.messageId), eq(deliveries.userId, row.userId));
        const [delivery] = await tx.select().from(deliveries).where(key);
        if (!delivery || delivery.sentAt || delivery.suppressedAt || !isSafeAnnouncementRetry(delivery)) return;
        const [message] = await tx.select().from(messages).where(eq(messages.id, row.messageId)).for("share");
        if (!message) return;
        try {
          const [account] = await tx.select().from(usersTable).where(eq(usersTable.id, row.userId)).for("share");
          const [pass] = await tx.select().from(passes).where(eq(passes.userId, row.userId)).for("share");
          const suppress = async () => {
            await db.update(deliveries).set({ suppressedAt: new Date(), attemptedAt: new Date(), lastError: null }).where(key);
            result.suppressed++;
          };
          if (!account || account.disabledAt || pass?.status !== "active") { await suppress(); return; }
          const recipient = await (options.loadRecipient ?? loadCourseAnnouncementRecipient)(row.userId);
          if (recipient.banned || recipient.locked || !membershipMessagesEnabled(recipient.unsafeMetadata)) { await suppress(); return; }
          const email = getVerifiedPrimaryEmail(recipient);
          if (!email) { await suppress(); return; }
          if (delivery.recipientEmail && delivery.recipientEmail !== email) { await suppress(); return; }
          if (!options.notify && !isEmailConfigured()) throw new Error("Sender email is not configured");
          // Commit intent separately before the irreversible send; retain the original deadline.
          await db.update(deliveries).set({
            recipientEmail: email, firstSendAttemptAt: delivery.firstSendAttemptAt ?? new Date(),
            attemptedAt: new Date(), lastError: "Delivery outcome uncertain; retry restricted to provider idempotency window",
          }).where(key);
          await (options.notify ?? sendEmail)({
            to: email, subject: message.subject, html: message.html,
            idempotencyKey: `member-message-${message.id}-${row.userId}`,
          });
          await db.update(deliveries).set({ sentAt: new Date(), lastError: null }).where(key);
          result.sent++;
        } catch (error) {
          await db.update(deliveries).set({ attemptedAt: new Date(), lastError: announcementErrorMessage(error) }).where(and(key, pending));
          result.failed++;
          logger.warn({ messageId: row.messageId, userId: row.userId }, "Member email failed; queued for safe retry");
        }
      });
    }
    return result;
  } finally { inFlight = false; }
}

export function startMemberMessageScheduler() {
  if (process.env.NODE_ENV !== "production") return () => {};
  const tick = () => { void deliverMemberMessages().catch((err) => logger.error({ err }, "Member message worker failed")); };
  const interval = setInterval(tick, 60_000);
  const initial = setTimeout(tick, 15_000);
  interval.unref(); initial.unref();
  return () => { clearInterval(interval); clearTimeout(initial); };
}
