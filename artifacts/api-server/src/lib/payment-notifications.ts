import {
  db,
  learningPassPaymentsTable,
  usersTable,
  workshopPaymentsTable,
  workshopsTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";

import { sendEmail } from "./email";
import { intlLocale, m } from "./i18n";

/**
 * Buyer-facing "your payment is confirmed" emails for payments the
 * background sweep in payment-reconciliation.ts settled to "paid" on its
 * own. A payment settled by the live webhook or by the buyer's own page
 * visit does not go through here -- the buyer either already saw the
 * success state or gets it the moment they reopen the page.
 */

function absoluteUrl(path: string): string {
  const base = process.env.LEARNING_PASS_PUBLIC_URL;
  if (!base) return path;
  try {
    return new URL(path, base).toString();
  } catch {
    return path;
  }
}

function adminNotificationRecipients(): string[] {
  return Array.from(
    new Set(
      (process.env.LEARNING_CONTENT_ADMIN_EMAILS ?? "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function notifyLearningPassPaymentSettled(orderId: string): Promise<void> {
  const [row] = await db
    .select({ email: usersTable.email })
    .from(learningPassPaymentsTable)
    .innerJoin(usersTable, eq(learningPassPaymentsTable.userId, usersTable.id))
    .where(eq(learningPassPaymentsTable.orderId, orderId))
    .limit(1);

  if (!row?.email) {
    // Thrown, not swallowed: the caller (the notification outbox in
    // payment-reconciliation.ts) only marks a row notified after a send
    // actually succeeds. Treating a missing email as success would
    // permanently clear the row without ever telling the buyer.
    throw new Error(
      `Cannot notify Learning Pass buyer for order ${orderId}: no verified email on file`,
    );
  }

  const accessUrl = absoluteUrl("/learning-pass");
  await sendEmail({
    to: row.email,
    subject: m("email.passActive.subject"),
    html:
      `<p>${m("email.passActive.body")}</p>` +
      `<p><a href="${accessUrl}">${m("email.passActive.cta")}</a></p>` +
      `<p style="color:#666;font-size:12px">${m("email.orderId", { orderId })}</p>`,
  });
}

export async function notifyWorkshopPaymentSettled(orderId: string): Promise<void> {
  const [row] = await db
    .select({
      email: usersTable.email,
      workshopTitle: workshopsTable.title,
      workshopSlug: workshopsTable.slug,
    })
    .from(workshopPaymentsTable)
    .innerJoin(usersTable, eq(workshopPaymentsTable.userId, usersTable.id))
    .innerJoin(workshopsTable, eq(workshopPaymentsTable.workshopId, workshopsTable.id))
    .where(eq(workshopPaymentsTable.orderId, orderId))
    .limit(1);

  if (!row?.email) {
    throw new Error(
      `Cannot notify workshop buyer for order ${orderId}: no verified email on file`,
    );
  }

  const accessUrl = absoluteUrl(`/workshops/${row.workshopSlug}`);
  await sendEmail({
    to: row.email,
    subject: m("email.workshopPaid.subject", { title: row.workshopTitle }),
    html:
      `<p>${m("email.workshopPaid.body", { title: row.workshopTitle })}</p>` +
      `<p><a href="${accessUrl}">${m("email.workshopPaid.cta")}</a></p>` +
      `<p style="color:#666;font-size:12px">${m("email.orderId", { orderId })}</p>`,
  });
}

export async function notifyWorkshopPaymentAdmin(orderId: string): Promise<void> {
  const recipients = adminNotificationRecipients();
  if (recipients.length === 0) {
    throw new Error(
      `Cannot notify workshop payment admin for order ${orderId}: ` +
        "LEARNING_CONTENT_ADMIN_EMAILS has no recipients",
    );
  }

  const [row] = await db
    .select({
      buyerEmail: usersTable.email,
      buyerFirstName: usersTable.firstName,
      buyerLastName: usersTable.lastName,
      workshopTitle: workshopsTable.title,
      workshopSlug: workshopsTable.slug,
      amount: workshopPaymentsTable.amount,
      currency: workshopPaymentsTable.currency,
      providerTransactionId: workshopPaymentsTable.providerTransactionId,
    })
    .from(workshopPaymentsTable)
    .innerJoin(usersTable, eq(workshopPaymentsTable.userId, usersTable.id))
    .innerJoin(workshopsTable, eq(workshopPaymentsTable.workshopId, workshopsTable.id))
    .where(eq(workshopPaymentsTable.orderId, orderId))
    .limit(1);

  if (!row) {
    throw new Error(`Cannot notify workshop payment admin for unknown order ${orderId}`);
  }

  const buyerName = [row.buyerFirstName, row.buyerLastName].filter(Boolean).join(" ");
  const workshopUrl = absoluteUrl(`/workshops/${row.workshopSlug}`);
  const buyerLabel = buyerName
    ? `${escapeHtml(buyerName)}${row.buyerEmail ? ` (${escapeHtml(row.buyerEmail)})` : ""}`
    : escapeHtml(row.buyerEmail ?? m("email.workshopAdmin.noEmail"));
  const transactionLabel = row.providerTransactionId
    ? `<p>${m("email.workshopAdmin.transaction", { id: escapeHtml(row.providerTransactionId) })}</p>`
    : "";

  await sendEmail({
    to: recipients,
    subject: m("email.workshopAdmin.subject", { title: row.workshopTitle }),
    html:
      `<p>${m("email.workshopAdmin.intro")}</p>` +
      `<p><strong>${m("email.workshopAdmin.workshop")}</strong> ${escapeHtml(row.workshopTitle)}</p>` +
      `<p><strong>${m("email.workshopAdmin.buyer")}</strong> ${buyerLabel}</p>` +
      `<p><strong>${m("email.workshopAdmin.amount")}</strong> ${escapeHtml(row.currency)} ${Number(row.amount).toLocaleString(intlLocale())}</p>` +
      transactionLabel +
      `<p><a href="${workshopUrl}">${m("email.workshopAdmin.cta")}</a></p>` +
      `<p style="color:#666;font-size:12px">${m("email.orderId", { orderId: escapeHtml(orderId) })}</p>`,
  });
}
