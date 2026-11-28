import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db, pool, usersTable as users, lifetimeEntitlementsTable as passes, discordLinksTable as links, discordOAuthStatesTable as states } from "@workspace/db";
import { beginDiscordLink, consumeDiscordState, disconnectDiscordUser, finishDiscordLink, getDiscordCommunity, syncDiscordUser } from "./discord-community";
import { DiscordError, roleIsAbove, type DiscordRequest } from "./discord-api";
import { m } from "./i18n";

const prefix = `discord-test-${randomUUID()}`;
const ids: string[] = [];
const previous = { ...process.env };
let serial = 0;
const guildId = "123456789012345678";
const roleId = "223456789012345678";
before(() => {
  Object.assign(process.env, { NODE_ENV: "production", DISCORD_CLIENT_ID: "323456789012345678",
    DISCORD_CLIENT_SECRET: "fixture-secret", DISCORD_BOT_TOKEN: "fixture-token",
    DISCORD_GUILD_ID: guildId, DISCORD_MEMBER_ROLE_ID: roleId,
    DISCORD_REDIRECT_URI: "https://example.test/api/community/discord/callback" });
});
after(async () => {
  if (ids.length) {
    await db.delete(links).where(inArray(links.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
  }
  for (const key of ["NODE_ENV", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "DISCORD_MEMBER_ROLE_ID", "DISCORD_REDIRECT_URI"]) {
    if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
  }
  await pool.end();
});
async function fixture(active = true) {
  const id = `${prefix}-${++serial}`; ids.push(id);
  await db.insert(users).values({ id, role: "learner" });
  await db.insert(passes).values({ userId: id, status: active ? "active" : "revoked" });
  return id;
}
async function linked(id: string) {
  const discordUserId = String(423456789012345678n + BigInt(serial));
  await db.insert(links).values({ userId: id, discordUserId, discordUsername: "fixture-member", guildId, roleId });
  return discordUserId;
}
async function linkRow(id: string) {
  return (await db.select().from(links).where(eq(links.userId, id)))[0];
}
function fakeDiscord(options: { missing?: boolean; failRemoval?: boolean; pending?: boolean } = {}) {
  const roleSet = new Set(["unrelated-role"]);
  const calls: { path: string; method: string; body?: RequestInit["body"] }[] = [];
  const request = (async (path: string, init: RequestInit = {}) => {
    calls.push({ path, method: init.method ?? "GET", body: init.body });
    if (options.missing) throw new DiscordError(404, "Unknown Member", 60000, 10007);
    if ((init.method ?? "GET") === "GET") return { roles: [...roleSet], pending: options.pending };
    if (options.failRemoval && init.method === "DELETE") throw new DiscordError(429, "Rate limited", 125_000);
    if (init.method === "PUT") roleSet.add(roleId);
    if (init.method === "DELETE") roleSet.delete(roleId);
    return null;
  }) as DiscordRequest;
  return { request, calls, roleSet };
}
it("binds short-lived OAuth state to the initiating platform user and consumes it only once", async () => {
  const a = await fixture(), b = await fixture();
  const flow = await beginDiscordLink(a);
  const url = new URL(flow.url);
  assert.equal(url.searchParams.get("scope"), "identify guilds.join");
  assert.equal(url.searchParams.get("redirect_uri"), process.env.DISCORD_REDIRECT_URI);
  assert.equal(await consumeDiscordState(b, flow.state), false);
  assert.equal(await consumeDiscordState(a, flow.state), true);
  assert.equal(await consumeDiscordState(a, flow.state), false);
  const newer = await beginDiscordLink(a);
  await db.update(states).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(states.userId, a));
  assert.equal(await consumeDiscordState(a, newer.state), false);
});
it("adds only the dedicated membership role and removes it after revocation or account disabling", async () => {
  const id = await fixture(); await linked(id);
  const mock = fakeDiscord();
  await syncDiscordUser(id, mock.request);
  assert.equal((await getDiscordCommunity(id)).status, "active");
  assert.deepEqual([...mock.roleSet], ["unrelated-role", roleId]);
  assert.ok(mock.calls.some(c => c.path.endsWith(`/roles/${roleId}`) && c.method === "PUT" && c.body === undefined));
  await db.update(passes).set({ status: "revoked" }).where(eq(passes.userId, id));
  await syncDiscordUser(id, mock.request);
  assert.equal((await linkRow(id)).status, "inactive");
  assert.deepEqual([...mock.roleSet], ["unrelated-role"]);
  await db.update(passes).set({ status: "active", provider: "manual" }).where(eq(passes.userId, id));
  await syncDiscordUser(id, mock.request);
  assert.ok(mock.roleSet.has(roleId), "independent manual entitlement grants access");
  await db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, id));
  await syncDiscordUser(id, mock.request);
  assert.ok(!mock.roleSet.has(roleId));
  assert.ok(mock.roleSet.has("unrelated-role"));
});
it("does not bypass Discord membership screening", async () => {
  const id = await fixture(); await linked(id);
  const mock = fakeDiscord({ pending: true });
  await syncDiscordUser(id, mock.request);
  assert.equal((await linkRow(id)).status, "pending");
  assert.ok(!mock.roleSet.has(roleId));
  assert.equal(mock.calls.length, 1);
});
it("keeps a durable disconnect tombstone on rate limits and retries only dedicated role removal", async () => {
  const id = await fixture(); await linked(id);
  const mock = fakeDiscord({ failRemoval: true }); mock.roleSet.add(roleId);
  await disconnectDiscordUser(id, mock.request);
  let row = await linkRow(id);
  assert.ok(row.disconnectRequestedAt);
  assert.equal(row.status, "disconnecting");
  assert.ok(row.nextAttemptAt.getTime() >= Date.now() + 120_000);
  const retry = fakeDiscord(); retry.roleSet.add(roleId);
  await syncDiscordUser(id, retry.request);
  row = await linkRow(id);
  assert.equal(row, undefined);
  assert.deepEqual([...retry.roleSet], ["unrelated-role"]);
});
it("treats only Unknown Member as safe absence, never Unknown Guild or permission failure", async () => {
  const id = await fixture(); await linked(id);
  const unknownGuild = (async () => { throw new DiscordError(404, "Unknown Guild", 60000, 10004); }) as DiscordRequest;
  await disconnectDiscordUser(id, unknownGuild);
  assert.ok((await linkRow(id)).disconnectRequestedAt);
  await syncDiscordUser(id, fakeDiscord({ missing: true }).request);
  assert.equal(await linkRow(id), undefined);
});
it("links verified Discord identity without persisting tokens, and rejects duplicate account ownership", async () => {
  const a = await fixture(false), b = await fixture(false);
  const identity = { id: "523456789012345678", username: "fixture-discord" };
  const request = (async (path: string) => {
    assert.equal(path, "/users/@me"); return identity;
  }) as DiscordRequest;
  const exchange = async () => ({ access_token: "fake-access-token", scope: "identify guilds.join" });
  const revoked: string[] = [];
  const revoke = async (token: string) => { revoked.push(token); };
  const first = await beginDiscordLink(a); assert.ok(await consumeDiscordState(a, first.state));
  // Inactive members do not get silently added to Discord; role sync sees no membership.
  const requestWithAbsence = (async (path: string) => {
    if (path === "/users/@me") return identity;
    throw new DiscordError(404, "Unknown Member", 60000, 10007);
  }) as DiscordRequest;
  await finishDiscordLink(a, "fixture-code", first.state, requestWithAbsence, exchange, revoke);
  const row = await linkRow(a);
  assert.equal(row.discordUserId, identity.id);
  assert.ok(!JSON.stringify(row).includes("fake-access-token"));
  assert.deepEqual(revoked, ["fake-access-token"]);
  const second = await beginDiscordLink(b); assert.ok(await consumeDiscordState(b, second.state));
  await assert.rejects(finishDiscordLink(b, "fixture-code", second.state, request, exchange, revoke), { message: m("discord.alreadyLinked") });
  assert.equal(await linkRow(b), undefined);
});
it("joins a consenting active member before assigning only the Learning Pass role", async () => {
  const id = await fixture();
  const flow = await beginDiscordLink(id); await consumeDiscordState(id, flow.state);
  let joined = false;
  const roleSet = new Set(["unrelated-role"]);
  const request = (async (path: string, init: RequestInit = {}, bearer?: string) => {
    if (path === "/users/@me") {
      assert.equal(bearer, "fixture-consent-token");
      return { id: "723456789012345678", username: "active-member" };
    }
    if (init.method === "PUT" && !path.includes("/roles/")) {
      assert.deepEqual(JSON.parse(String(init.body)), { access_token: "fixture-consent-token" });
      joined = true; return null;
    }
    assert.ok(joined);
    if (init.method === "PUT") { assert.ok(path.endsWith(`/roles/${roleId}`)); roleSet.add(roleId); return null; }
    return { roles: [...roleSet] };
  }) as DiscordRequest;
  await finishDiscordLink(id, "fixture-code", flow.state, request,
    async () => ({ access_token: "fixture-consent-token", scope: "identify guilds.join" }), async () => {});
  assert.equal((await linkRow(id)).status, "active");
  assert.deepEqual([...roleSet], ["unrelated-role", roleId]);
});
it("prevents an in-flight OAuth callback from recreating a link after disconnect cancelled it", async () => {
  const id = await fixture();
  const flow = await beginDiscordLink(id); await consumeDiscordState(id, flow.state);
  await disconnectDiscordUser(id, fakeDiscord().request);
  await assert.rejects(finishDiscordLink(id, "fixture-code", flow.state,
    (async () => ({ id: "623456789012345678", username: "fixture" })) as DiscordRequest,
    async () => ({ access_token: "fake-token", scope: "identify guilds.join" }), async () => {}),
    { message: m("discord.linkExpired") });
  assert.equal(await linkRow(id), undefined);
});
it("never makes role mutations from development", async () => {
  const id = await fixture(); await linked(id);
  process.env.NODE_ENV = "development";
  const mock = fakeDiscord();
  try {
    await assert.rejects(syncDiscordUser(id, mock.request), { message: m("discord.syncProductionOnly") });
    await assert.rejects(disconnectDiscordUser(id, mock.request), { message: m("discord.disconnectProductionOnly") });
    assert.equal(mock.calls.length, 0);
  } finally { process.env.NODE_ENV = "production"; }
});
it("handles equal role positions using Discord snowflake tie-breaking", () => {
  const role = { name: "test", permissions: "0", position: 1, managed: false };
  assert.ok(roleIsAbove({ ...role, id: "100000000000000001" }, { ...role, id: "100000000000000002" }));
});
