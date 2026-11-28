import { createInsertSchema } from "drizzle-zod";
import { integer, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { usersTable } from "./auth";

export const adminUserChangesTable = pgTable("admin_user_changes", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  actorUserId: varchar("actor_user_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
  targetUserId: varchar("target_user_id").notNull().references(() => usersTable.id, { onDelete: "restrict" }),
  previousRole: varchar("previous_role", { length: 16 }),
  nextRole: varchar("next_role", { length: 16 }),
  previousDisabledAt: timestamp("previous_disabled_at", { withTimezone: true }),
  nextDisabledAt: timestamp("next_disabled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertAdminUserChangeSchema = createInsertSchema(adminUserChangesTable).omit({
  createdAt: true,
});
export type InsertAdminUserChange = z.infer<typeof insertAdminUserChangeSchema>;