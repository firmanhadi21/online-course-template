import { createInsertSchema } from "drizzle-zod";
import { boolean, integer, jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const learningContentTable = pgTable("learning_content", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  slug: varchar("slug", { length: 160 }).notNull().unique(),
  title: varchar("title", { length: 240 }).notNull(),
  shortDescription: text("short_description").notNull(),
  description: text("description").notNull(),
  type: varchar("type", { length: 60 }).notNull(),
  topic: varchar("topic", { length: 120 }).notNull(),
  language: varchar("language", { length: 80 }).notNull(),
  difficulty: varchar("difficulty", { length: 40 }).notNull(),
  estimatedTime: varchar("estimated_time", { length: 40 }).notNull(),
  featured: boolean("featured").notNull().default(false),
  accent: varchar("accent", { length: 80 }).notNull(),
  accessLevel: varchar("access_level", { length: 20 }).notNull().default("free"),
  status: varchar("status", { length: 20 }).notNull().default("published"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  outcomes: jsonb("outcomes").$type<string[]>().notNull(),
  modules: jsonb("modules").$type<unknown[]>().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertLearningContentSchema = createInsertSchema(learningContentTable).omit({
  createdAt: true,
  updatedAt: true,
});

export type InsertLearningContent = z.infer<typeof insertLearningContentSchema>;
export type LearningContent = typeof learningContentTable.$inferSelect;