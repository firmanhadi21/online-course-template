import { pgTable, varchar, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./auth";

// Retain disconnecting links until role removal is confirmed. Never store OAuth tokens.
export const discordLinksTable = pgTable("discord_links", {
  userId: varchar("user_id").primaryKey().references(() => usersTable.id, { onDelete: "restrict" }),
  discordUserId: varchar("discord_user_id", { length: 24 }).notNull().unique(),
  discordUsername: varchar("discord_username", { length: 100 }).notNull(),
  guildId: varchar("guild_id", { length: 24 }).notNull(),
  roleId: varchar("role_id", { length: 24 }).notNull(),
  status: varchar("status", { length: 24 }).notNull().default("pending"),
  disconnectRequestedAt: timestamp("disconnect_requested_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: varchar("last_error", { length: 400 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("discord_links_due_idx").on(t.nextAttemptAt)]);
export const insertDiscordLinkSchema = createInsertSchema(discordLinksTable);
export type InsertDiscordLink = z.infer<typeof insertDiscordLinkSchema>;
export type DiscordLink = typeof discordLinksTable.$inferSelect;

export const discordOAuthStatesTable = pgTable("discord_oauth_states", {
  stateHash: varchar("state_hash", { length: 64 }).primaryKey(),
  userId: varchar("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
}, t => [index("discord_oauth_states_expiry_idx").on(t.expiresAt)]);
export const insertDiscordOAuthStateSchema = createInsertSchema(discordOAuthStatesTable);
export type InsertDiscordOAuthState = z.infer<typeof insertDiscordOAuthStateSchema>;
