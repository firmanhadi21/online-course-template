import { createInsertSchema } from "drizzle-zod";
import { index, integer, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

import { usersTable } from "./auth";

/**
 * Auditable creator-issued Learning Pass grants. Preparing rows durably
 * reserve an invitation attempt, but are never claimable or publicly listed.
 */
export const manualPassGrantsTable = pgTable(
  "manual_pass_grants",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    email: varchar("email", { length: 320 }).notNull().unique(),
    userId: varchar("user_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    createdByUserId: varchar("created_by_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "restrict" }),
    clerkInvitationId: varchar("clerk_invitation_id", { length: 240 }).unique(),
    invitationEmailSentAt: timestamp("invitation_email_sent_at", { withTimezone: true }),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
  },
  (table) => [
    index("manual_pass_grants_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("manual_pass_grants_user_idx").on(table.userId),
  ],
);

export const insertManualPassGrantSchema = createInsertSchema(
  manualPassGrantsTable,
).omit({
  createdAt: true,
});

export type InsertManualPassGrant = z.infer<typeof insertManualPassGrantSchema>;
export type ManualPassGrant = typeof manualPassGrantsTable.$inferSelect;