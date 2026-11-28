import { jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

import { usersTable } from "./auth";

export const learnerProgressTable = pgTable("learner_progress", {
  userId: varchar("user_id")
    .primaryKey()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  progress: jsonb("progress").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type LearnerProgressRecord = typeof learnerProgressTable.$inferSelect;