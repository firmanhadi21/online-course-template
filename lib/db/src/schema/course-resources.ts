import { createInsertSchema } from "drizzle-zod";
import { index, integer, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { learningContentTable } from "./learning-content";

export const courseResourcesTable = pgTable("course_resources", {
  id: varchar("id", { length: 36 }).primaryKey(),
  courseSlug: varchar("course_slug", { length: 160 }).notNull()
    .references(() => learningContentTable.slug, { onDelete: "cascade", onUpdate: "cascade" }),
  title: varchar("title", { length: 240 }).notNull(),
  description: text("description").notNull().default(""),
  kind: varchar("kind", { length: 12 }).notNull().default("file"),
  externalUrl: varchar("external_url", { length: 2048 }),
  fileName: varchar("file_name", { length: 255 }),
  objectName: varchar("object_name", { length: 1024 }),
  sizeBytes: integer("size_bytes"),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("course_resources_course_slug_idx").on(table.courseSlug)]);

export const insertCourseResourceSchema = createInsertSchema(courseResourcesTable).omit({
  createdAt: true,
});
export type InsertCourseResource = z.infer<typeof insertCourseResourceSchema>;
export type CourseResource = typeof courseResourcesTable.$inferSelect;