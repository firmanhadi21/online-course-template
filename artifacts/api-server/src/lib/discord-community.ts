import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, eq, gt, ilike, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, discordLinksTable as links, discordOAuthStatesTable as states, lifetimeEntitlementsTable as passes, usersTable as users } from "@workspace/db";
import { discordConfig, discordRequest, discordSyncEnabled, DiscordError, type DiscordRequest } from "./discord-api";
import { logger } from "./logger";
import { m } from "./i18n";
import { site } from "@workspace/site-config";

export class CommunityError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}
export const stateHash = (state: string) => createHash("sha256").update(state).digest("hex");
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function lockUser(tx: Tx, userId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(68143, hashtext(${userId}))`);
}
async function eligible(userId: string, executor: typeof db | Tx = db) {
  const [row] = await executor.select({ disabledAt: users.disabledAt, status: passes.status }).from(users)
    .leftJoin(passes, eq(passes.userId, users.id)).where(eq(users.id, userId)).limit(1);
  return Boolean(row && !row.disabledAt && row.status === "active");
}
export async function getDiscordCommunity(userId: string) {
  const [link] = await db.select().from(links).where(eq(links.userId, userId)).limit(1);
  return {
    configured: discordConfig().configured, syncEnabled: discordSyncEnabled(), hasLearningPass: await eligible(userId),
    serverUrl: discordConfig().serverUrl, linked: Boolean(link && !link.disconnectRequestedAt),
    disconnectPending: Boolean(link?.disconnectRequestedAt), discordUsername: link?.discordUsername ?? null,
    status: link?.disconnectRequestedAt ? "disconnecting" : link?.status ?? "unlinked",
    lastSyncedAt: link?.lastSyncedAt?.toISOString() ?? null, lastError: link?.lastError ?? null,
  };
}
export async function beginDiscordLink(userId: string) {
  const config = discordConfig();
  if (!config.configured) throw new CommunityError(503, m("discord.notConfigured"));
  const state = randomBytes(32).toString("hex");
  await db.transaction(async tx => {
    await lockUser(tx, userId);
    const [existing] = await tx.select().from(links).where(eq(links.userId, userId));
    if (existing?.disconnectRequestedAt) throw new CommunityError(409, m("discord.waitForDisconnect"));
    // Starting a new flow invalidates older tabs for this account.
    await tx.delete(states).where(eq(states.userId, userId));
    await tx.insert(states).values({ stateHash: stateHash(state), userId, expiresAt: new Date(Date.now() + 10 * 60_000) });
  });
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({ client_id: config.clientId!, response_type: "code",
    scope: "identify guilds.join", redirect_uri: config.redirectUri, state, prompt: "consent" }).toString();
  return { url: url.toString(), state };
}
export async function consumeDiscordState(userId: string, state: string) {
  if (!/^[a-f0-9]{64}$/.test(state)) return false;
  const consumed = await db.update(states).set({ consumedAt: new Date() })
    .where(and(eq(states.stateHash, stateHash(state)), eq(states.userId, userId),
      isNull(states.consumedAt), gt(states.expiresAt, new Date()))).returning({ hash: states.stateHash });
  return consumed.length === 1;
}

type Token = { access_token: string; scope: string };
export async function exchangeDiscordCode(code: string): Promise<Token> {
  const config = discordConfig();
  let res: Response;
  try {
    res = await fetch("https://discord.com/api/v10/oauth2/token", { method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId!, client_secret: config.clientSecret!,
        grant_type: "authorization_code", code, redirect_uri: config.redirectUri }) });
  } catch { throw new CommunityError(502, m("discord.authFailed")); }
  const token = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok || typeof token?.access_token !== "string" || typeof token?.scope !== "string" ||
      !token.scope.split(" ").includes("identify") || !token.scope.split(" ").includes("guilds.join"))
    throw new CommunityError(502, m("discord.authIncomplete"));
  return { access_token: token.access_token, scope: token.scope };
}
async function revokeToken(token: string) {
  const config = discordConfig();
  try {
    await fetch("https://discord.com/api/v10/oauth2/token/revoke", { method: "POST", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId!, client_secret: config.clientSecret!, token }) });
  } catch { /* No tokens are persisted; they expire at Discord if revocation is unavailable. */ }
}
export async function finishDiscordLink(userId: string, code: string, state: string, request: DiscordRequest = discordRequest,
  exchange = exchangeDiscordCode, revoke = revokeToken) {
  const token = await exchange(code);
  try {
    const identity = await request<{ id: string; username: string; bot?: boolean }>("/users/@me", {}, token.access_token);
    if (!/^\d{17,24}$/.test(identity.id) || identity.bot || typeof identity.username !== "string") throw new CommunityError(400, m("discord.invalidAccount"));
    const config = discordConfig();
    await db.transaction(async tx => {
      await lockUser(tx, userId);
      const [intent] = await tx.select().from(states).where(and(eq(states.stateHash, stateHash(state)), eq(states.userId, userId)));
      if (!intent?.consumedAt || intent.expiresAt.getTime() <= Date.now())
        throw new CommunityError(409, m("discord.linkExpired"));
      const [existing] = await tx.select().from(links).where(eq(links.userId, userId));
      if (existing && (existing.discordUserId !== identity.id || existing.disconnectRequestedAt))
        throw new CommunityError(409, m("discord.disconnectPrevious"));
      const [other] = await tx.select().from(links).where(eq(links.discordUserId, identity.id));
      if (other && other.userId !== userId) throw new CommunityError(409, m("discord.alreadyLinked"));
      try {
        await tx.insert(links).values({ userId, discordUserId: identity.id, discordUsername: identity.username.slice(0, 100),
          guildId: config.guildId!, roleId: config.roleId! })
          .onConflictDoUpdate({ target: links.userId, set: { discordUsername: identity.username.slice(0, 100), nextAttemptAt: new Date() } });
      } catch (error) {
        // A concurrent callback from a different platform account may win the unique Discord ID.
        if ((error as { cause?: { code?: string }; code?: string }).code === "23505" ||
            (error as { cause?: { code?: string } }).cause?.code === "23505")
          throw new CommunityError(409, m("discord.alreadyLinked"));
        throw error;
      }
      await tx.delete(states).where(eq(states.stateHash, stateHash(state)));
      // Joining is user-consented and only for currently active Pass members.
      // Do not pass a roles array here: it could replace unrelated roles.
      if (discordSyncEnabled() && await eligible(userId, tx)) {
        try { await request(`/guilds/${config.guildId}/members/${identity.id}`, {
          method: "PUT", body: JSON.stringify({ access_token: token.access_token }) }); }
        catch (error) {
          await tx.update(links).set({ status: "error", lastError: error instanceof DiscordError ? error.message : m("discord.joinFailed") })
            .where(eq(links.userId, userId));
        }
      }
    });
    if (discordSyncEnabled()) await syncDiscordUser(userId, request);
  } finally { await revoke(token.access_token); }
}

// A dedicated role endpoint preserves every unrelated role. Retain cleanup
// intent until Discord confirms removal, including across crashes and timeouts.
export async function syncDiscordUser(userId: string, request: DiscordRequest = discordRequest) {
  if (!discordSyncEnabled()) throw new CommunityError(503, m("discord.syncProductionOnly"));
  return db.transaction(async tx => {
    await lockUser(tx, userId);
    const [link] = await tx.select().from(links).where(eq(links.userId, userId));
    if (!link) return true;
    const active = !link.disconnectRequestedAt && await eligible(userId, tx);
    try {
      let member: { roles: string[]; pending?: boolean } | undefined;
      try { member = await request(`/guilds/${link.guildId}/members/${link.discordUserId}`); }
      catch (error) {
        if (!(error instanceof DiscordError && error.statusCode === 404 && error.providerCode === 10007)) throw error;
      }
      const hasRole = Boolean(member?.roles.includes(link.roleId));
      if (member && hasRole !== active && !(active && member.pending)) {
        await request(`/guilds/${link.guildId}/members/${link.discordUserId}/roles/${link.roleId}`, {
          method: active ? "PUT" : "DELETE", headers: { "X-Audit-Log-Reason": encodeURIComponent(`${site.name} Learning Pass access synchronization`) },
        });
      }
      if (link.disconnectRequestedAt) {
        await tx.delete(links).where(eq(links.userId, userId));
      } else {
        await tx.update(links).set({ status: member ? (active ? (member.pending ? "pending" : "active") : "inactive") : "not_member",
          lastError: member?.pending ? m("discord.finishOnboarding") : null,
          lastSyncedAt: new Date(), nextAttemptAt: new Date(Date.now() + 5 * 60_000) }).where(eq(links.userId, userId));
      }
      return true;
    } catch (error) {
      const delay = error instanceof DiscordError ? Math.max(60_000, error.retryAfterMs) : 60_000;
      await tx.update(links).set({ status: link.disconnectRequestedAt ? "disconnecting" : "error",
        lastError: error instanceof DiscordError ? error.message : m("discord.syncFailedRetry"),
        nextAttemptAt: new Date(Date.now() + delay) }).where(eq(links.userId, userId));
      return false;
    }
  });
}
export async function disconnectDiscordUser(userId: string, request: DiscordRequest = discordRequest) {
  if (!discordSyncEnabled()) throw new CommunityError(503, m("discord.disconnectProductionOnly"));
  await db.transaction(async tx => {
    await lockUser(tx, userId);
    await tx.delete(states).where(eq(states.userId, userId));
    await tx.update(links).set({ disconnectRequestedAt: new Date(), status: "disconnecting", nextAttemptAt: new Date() }).where(eq(links.userId, userId));
  });
  await syncDiscordUser(userId, request);
}
export async function listDiscordMembers(search: string, page: number) {
  const match = search ? or(ilike(users.email, `%${search}%`), ilike(links.discordUsername, `%${search}%`), ilike(users.firstName, `%${search}%`), ilike(users.lastName, `%${search}%`)) : undefined;
  const from = () => db.select({ link: links, email: users.email, firstName: users.firstName, lastName: users.lastName,
    disabledAt: users.disabledAt, entitlementStatus: passes.status }).from(links)
    .innerJoin(users, eq(users.id, links.userId)).leftJoin(passes, eq(passes.userId, users.id));
  const [{ total }] = await db.select({ total: count() }).from(links).innerJoin(users, eq(users.id, links.userId)).where(match);
  const records = await from().where(match).orderBy(asc(links.createdAt)).limit(25).offset((page - 1) * 25);
  return { total, page, pageSize: 25, members: records.map(r => ({
    userId: r.link.userId, email: r.email, name: [r.firstName, r.lastName].filter(Boolean).join(" ") || r.email || r.link.userId,
    hasLearningPass: r.entitlementStatus === "active", disabled: Boolean(r.disabledAt),
    discordUsername: r.link.discordUsername, discordUserId: r.link.discordUserId,
    status: r.link.disconnectRequestedAt ? "disconnecting" : r.link.status,
    lastSyncedAt: r.link.lastSyncedAt?.toISOString() ?? null, lastError: r.link.lastError,
  })) };
}
let sweeping = false;
export async function sweepDiscordLinks() {
  if (sweeping || !discordSyncEnabled()) return;
  sweeping = true;
  try {
    await db.delete(states).where(lt(states.expiresAt, new Date()));
    const due = await db.select({ userId: links.userId }).from(links).where(lte(links.nextAttemptAt, new Date()))
      .orderBy(asc(links.nextAttemptAt)).limit(50);
    for (const row of due) {
      try { await syncDiscordUser(row.userId); }
      catch { logger.warn("A Discord membership sync could not complete; retained for retry"); }
    }
  } finally { sweeping = false; }
}
export function startDiscordCommunityScheduler() {
  if (!discordSyncEnabled()) return;
  const run = () => { void sweepDiscordLinks().catch(() => logger.warn("Discord sweep failed; will retry")); };
  const timer = setInterval(run, 60_000); timer.unref();
  const startup = setTimeout(run, 15_000); startup.unref();
}
