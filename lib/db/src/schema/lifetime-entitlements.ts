import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

import { usersTable } from "./auth";

export const lifetimeEntitlementsTable = pgTable(
  "lifetime_entitlements",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: varchar("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" })
      .unique(),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    provider: varchar("provider", { length: 40 }),
    providerReference: varchar("provider_reference", { length: 240 }).unique(),
    activatedAt: timestamp("activated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("lifetime_entitlements_user_status_idx").on(
      table.userId,
      table.status,
    ),
  ],
);

export const insertLifetimeEntitlementSchema = createInsertSchema(
  lifetimeEntitlementsTable,
).omit({
  createdAt: true,
  updatedAt: true,
});

export type InsertLifetimeEntitlement = z.infer<
  typeof insertLifetimeEntitlementSchema
>;
export type LifetimeEntitlement =
  typeof lifetimeEntitlementsTable.$inferSelect;