import { pgTable, uuid, varchar, text, timestamp, primaryKey, index } from "drizzle-orm/pg-core";
import { usersTable } from "./auth";

export const memberMessagesTable = pgTable("member_messages", {
  id: uuid("id").primaryKey(),
  actorUserId: varchar("actor_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  subject: varchar("subject", { length: 200 }).notNull(),
  body: text("body").notNull(),
  html: text("html").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memberMessageDeliveriesTable = pgTable("member_message_deliveries", {
  messageId: uuid("message_id").notNull().references(() => memberMessagesTable.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  recipientEmail: varchar("recipient_email"),
  firstSendAttemptAt: timestamp("first_send_attempt_at", { withTimezone: true }),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  suppressedAt: timestamp("suppressed_at", { withTimezone: true }),
  lastError: text("last_error"),
}, (table) => [
  primaryKey({ columns: [table.messageId, table.userId] }),
  index("member_message_pending_idx").on(table.sentAt, table.suppressedAt, table.attemptedAt),
]);
