import { createInsertSchema } from "drizzle-zod";
import { index, integer, pgTable, primaryKey, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { usersTable } from "./auth";
import { learningContentTable } from "./learning-content";

// A course gets one first-publication event, even across unpublish/republish.
export const courseAnnouncementsTable = pgTable("course_announcements", {
  courseId: integer("course_id").primaryKey()
    .references(() => learningContentTable.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 240 }).notNull(),
  slug: varchar("slug", { length: 160 }).notNull(),
  shortDescription: text("short_description").notNull(),
  accessLevel: varchar("access_level", { length: 20 }).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
});

export const courseAnnouncementDeliveriesTable = pgTable("course_announcement_deliveries", {
  courseId: integer("course_id").notNull()
    .references(() => courseAnnouncementsTable.courseId, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  // Persist the attempted recipient so retry payloads stay stable at the provider.
  recipientEmail: varchar("recipient_email"),
  // Never renewed by retries: Resend retains idempotency keys for only 24h.
  firstSendAttemptAt: timestamp("first_send_attempt_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  suppressedAt: timestamp("suppressed_at", { withTimezone: true }),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  lastError: text("last_error"),
}, (table) => [
  primaryKey({ columns: [table.courseId, table.userId] }),
  index("course_announcement_pending_idx").on(table.sentAt, table.suppressedAt, table.attemptedAt),
]);

export const insertCourseAnnouncementSchema = createInsertSchema(courseAnnouncementsTable);
export type InsertCourseAnnouncement = z.infer<typeof insertCourseAnnouncementSchema>;
export type CourseAnnouncement = typeof courseAnnouncementsTable.$inferSelect;