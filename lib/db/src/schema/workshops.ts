import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";

import { usersTable } from "./auth";

/**
 * Creator-managed, learner-facing live-event catalogue. Workshops retain
 * integer IDR pricing; webinars use accessType member_only/free and a zero
 * price.
 */
export const workshopsTable = pgTable(
  "workshops",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    slug: varchar("slug", { length: 160 }).notNull().unique(),
    title: varchar("title", { length: 240 }).notNull(),
    shortDescription: text("short_description").notNull(),
    description: text("description").notNull(),
    format: varchar("format", { length: 120 }).notNull().default("Workshop daring"),
    eventType: varchar("event_type", { length: 20 }).notNull().default("workshop"),
    // Keep the existing physical column name so deployed workshop records do
    // not need a destructive schema rename. Its meaning is interpreted
    // according to eventType.
    pricingType: varchar("access_level", { length: 20 }).notNull().default("free"),
    price: integer("price").notNull().default(0),
    currency: varchar("currency", { length: 3 }).notNull().default("IDR"),
    availability: varchar("availability", { length: 20 }).notNull().default("upcoming"),
    capacity: integer("capacity"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    hostName: varchar("host_name", { length: 240 }),
    meetingUrl: varchar("meeting_url", { length: 1000 }),
    meetingDetails: text("meeting_details"),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("workshops_public_idx").on(table.status, table.availability),
    index("workshops_public_type_idx").on(table.status, table.eventType),
  ],
);

/**
 * A price snapshot for each workshop checkout. A successful record is the
 * learner's durable proof of purchase, separate from the mutable catalogue.
 */
export const workshopPaymentsTable = pgTable(
  "workshop_payments",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    orderId: varchar("order_id", { length: 64 }).notNull().unique(),
    workshopId: varchar("workshop_id", { length: 36 })
      .notNull()
      .references(() => workshopsTable.id, { onDelete: "restrict" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 40 }).notNull().default("midtrans"),
    standardAmount: integer("standard_amount").notNull(),
    discountAmount: integer("discount_amount").notNull().default(0),
    amount: integer("amount").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("IDR"),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    providerTransactionId: varchar("provider_transaction_id", { length: 240 }),
    providerStatus: varchar("provider_status", { length: 60 }),
    // Set only when the background reconciliation sweep (not the webhook or
    // an on-visit check) is the one that settles this payment to "paid" --
    // the buyer needs an email since they aren't watching the page. Cleared
    // (by setting notifiedAt) once that email is confirmed sent, so a
    // pending row survives process restarts and gets retried.
    notificationDueAt: timestamp("notification_due_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    // Updated on every delivery attempt, success or failure. Delivery
    // prioritizes never-attempted rows first, then least-recently-attempted
    // -- so a row that keeps failing (e.g. a misconfigured sender) is
    // pushed to the back of the queue instead of monopolizing every batch
    // and starving newer notifications from ever being attempted.
    notificationAttemptedAt: timestamp("notification_attempted_at", { withTimezone: true }),
    // Admin notifications are a separate outbox because the buyer
    // notification is intentionally only created for sweep-reconciled
    // payments, while admins should hear about every successful registration.
    adminNotificationDueAt: timestamp("admin_notification_due_at", { withTimezone: true }),
    adminNotifiedAt: timestamp("admin_notified_at", { withTimezone: true }),
    adminNotificationAttemptedAt: timestamp("admin_notification_attempted_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("workshop_payments_user_created_idx").on(table.userId, table.createdAt),
    index("workshop_payments_workshop_user_idx").on(table.workshopId, table.userId),
    index("workshop_payments_notification_pending_idx")
      .on(table.notificationDueAt)
      .where(sql`${table.notifiedAt} is null`),
    index("workshop_payments_admin_notification_pending_idx")
      .on(table.adminNotificationDueAt)
      .where(sql`${table.adminNotifiedAt} is null`),
    uniqueIndex("workshop_payments_one_pending_per_user_workshop_idx")
      .on(table.userId, table.workshopId)
      .where(sql`${table.status} in ('creating', 'pending')`),
  ],
);

/**
 * A learner's attendance reservation for a webinar. Reservations are
 * intentionally separate from workshop payments: webinars never enter
 * Midtrans checkout, and deleting this row is enough to cancel attendance.
 *
 * Reminder delivery is an outbox on the reservation itself. A successful
 * send sets reminderSentAt; a suppressed send (the learner opted out of
 * workshop/event updates) sets reminderSuppressedAt. Failed sends retain both
 * fields as null so the scheduler can retry them.
 */
export const webinarReservationsTable = pgTable(
  "webinar_reservations",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    webinarId: varchar("webinar_id", { length: 36 })
      .notNull()
      .references(() => workshopsTable.id, { onDelete: "cascade" }),
    userId: varchar("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    // Keep the raw Clerk id for reminder preference lookups. This can differ
    // from userId for accounts migrated from an older auth system.
    clerkUserId: varchar("clerk_user_id"),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    reminderSuppressedAt: timestamp("reminder_suppressed_at", { withTimezone: true }),
    reminderAttemptedAt: timestamp("reminder_attempted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("webinar_reservations_webinar_user_idx").on(table.webinarId, table.userId),
    index("webinar_reservations_user_idx").on(table.userId, table.reservedAt),
    index("webinar_reservations_reminders_idx").on(table.reminderSentAt, table.reminderSuppressedAt),
  ],
);

export const insertWorkshopSchema = createInsertSchema(workshopsTable).omit({
  createdAt: true,
  updatedAt: true,
});
export const insertWorkshopPaymentSchema = createInsertSchema(workshopPaymentsTable).omit({
  createdAt: true,
  updatedAt: true,
});
export const insertWebinarReservationSchema = createInsertSchema(webinarReservationsTable);

export type InsertWorkshop = z.infer<typeof insertWorkshopSchema>;
export type Workshop = typeof workshopsTable.$inferSelect;
export type InsertWorkshopPayment = z.infer<typeof insertWorkshopPaymentSchema>;
export type WorkshopPayment = typeof workshopPaymentsTable.$inferSelect;
export type InsertWebinarReservation = z.infer<typeof insertWebinarReservationSchema>;
export type WebinarReservation = typeof webinarReservationsTable.$inferSelect;