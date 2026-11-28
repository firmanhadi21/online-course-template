import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";

import { usersTable } from "./auth";

/**
 * An immutable record of every Midtrans Learning Pass order. The entitlement
 * is intentionally separate: this table provides an idempotency boundary for
 * provider notifications and a trustworthy status for the return screen.
 */
export const learningPassPaymentsTable = pgTable(
  "learning_pass_payments",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    orderId: varchar("order_id", { length: 64 }).notNull().unique(),
    userId: varchar("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 40 }).notNull().default("midtrans"),
    amount: integer("amount").notNull(),
    promoCode: varchar("promo_code", { length: 32 }),
    discountAmount: integer("discount_amount").notNull().default(0),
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("learning_pass_payments_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("learning_pass_payments_status_idx").on(table.status),
    index("learning_pass_payments_notification_pending_idx")
      .on(table.notificationDueAt)
      .where(sql`${table.notifiedAt} is null`),
    uniqueIndex("learning_pass_payments_one_pending_per_user_idx")
      .on(table.userId)
      .where(sql`${table.status} in ('creating', 'pending')`),
  ],
);

export const insertLearningPassPaymentSchema = createInsertSchema(
  learningPassPaymentsTable,
).omit({
  createdAt: true,
  updatedAt: true,
});

export type InsertLearningPassPayment = z.infer<
  typeof insertLearningPassPaymentSchema
>;
export type LearningPassPayment = typeof learningPassPaymentsTable.$inferSelect;