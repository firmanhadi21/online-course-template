import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { after, before, it } from "node:test";
import { clerkClient, type ExpressRequestWithAuth } from "@clerk/express";
import { db, pool, usersTable, discordOAuthStatesTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import express from "express";
import router from "./discord-community";

const learner = `discord-route-learner-${randomUUID()}`;
const admin = `discord-route-admin-${randomUUID()}`;
const getUser = clerkClient.users.getUser;
const previous = { ...process.env };
before(async () => {
  Object.assign(process.env, { NODE_ENV: "development", DISCORD_CLIENT_ID: "323456789012345678",
    DISCORD_CLIENT_SECRET: "fixture-secret", DISCORD_BOT_TOKEN: "fixture-token",
    DISCORD_GUILD_ID: "123456789012345678", DISCORD_MEMBER_ROLE_ID: "223456789012345678",
    DISCORD_REDIRECT_URI: "https://example.test/api/community/discord/callback" });
  delete process.env.PLATFORM_ADMIN_EMAILS;
  clerkClient.users.getUser = (async (id: string) => ({
    id, emailAddresses: [], primaryEmailAddressId: null,
  })) as unknown as typeof getUser;
  await db.insert(usersTable).values([{ id: learner, role: "learner" }, { id: admin, role: "admin" }]);
});
after(async () => {
  await db.delete(usersTable).where(inArray(usersTable.id, [learner, admin]));
  clerkClient.users.getUser = getUser;
  for (const key of ["NODE_ENV", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "DISCORD_MEMBER_ROLE_ID", "DISCORD_REDIRECT_URI", "PLATFORM_ADMIN_EMAILS"]) {
    if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
  }
  await pool.end();
});
it("enforces authentication, admin access, same-origin actions, no-store and browser-bound OAuth callback", async () => {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => {
    const id = req.header("x-test-user") ?? null;
    const auth = { userId: id, sessionClaims: id ? { userId: id } : null, sessionId: id ? `session-${id}` : null,
      sessionStatus: id ? "active" : null, isAuthenticated: Boolean(id), tokenType: "session_token" };
    (req as ExpressRequestWithAuth).auth = Object.assign(() => auth as ReturnType<ExpressRequestWithAuth["auth"]>,
      { [Symbol.for("@clerk/express.auth")]: true });
    Object.assign(req, { log: { info() {}, warn() {}, error() {} } }); next();
  });
  app.use(router);
  const server = http.createServer(app).listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const headers = { "x-test-user": learner, "X-Discord-Action": "1" };
  try {
    assert.equal((await fetch(`${base}/community/discord`)).status, 401);
    assert.equal((await fetch(`${base}/admin/discord`, { headers })).status, 403);
    const status = await fetch(`${base}/community/discord`, { headers });
    assert.equal(status.headers.get("cache-control"), "no-store");
    const state = await status.json() as { status: string; hasLearningPass: boolean };
    assert.equal(state.status, "unlinked"); assert.equal(state.hasLearningPass, false);
    assert.equal((await fetch(`${base}/community/discord/connect`, { method: "POST", headers: { "x-test-user": learner } })).status, 403);
    assert.equal((await fetch(`${base}/community/discord/connect`, { method: "POST", headers: { ...headers, "Sec-Fetch-Site": "cross-site" } })).status, 403);
    const start = await fetch(`${base}/community/discord/connect`, { method: "POST", headers });
    assert.equal(start.status, 200);
    const cookie = start.headers.get("set-cookie")!;
    assert.ok(cookie.includes("HttpOnly")); assert.ok(cookie.includes("Secure")); assert.ok(cookie.includes("SameSite=Lax"));
    const flow = await start.json() as { url: string };
    const rawState = new URL(flow.url).searchParams.get("state")!;
    const [stored] = await db.select().from(discordOAuthStatesTable).where(eq(discordOAuthStatesTable.userId, learner));
    assert.notEqual(stored.stateHash, rawState);
    const callback = `${base}/community/discord/callback?state=${rawState}&error=access_denied`;
    const wrongBrowser = await fetch(callback, { headers, redirect: "manual" });
    assert.equal(wrongBrowser.headers.get("location"), "/community?discord=expired");
    const valid = await fetch(callback, { headers: { ...headers, Cookie: cookie.split(";")[0] }, redirect: "manual" });
    assert.equal(valid.status, 303);
    assert.equal(valid.headers.get("location"), "/community?discord=cancelled");
    const replay = await fetch(callback, { headers: { ...headers, Cookie: cookie.split(";")[0] }, redirect: "manual" });
    assert.equal(replay.headers.get("location"), "/community?discord=expired");
    assert.equal((await fetch(`${base}/community/discord/sync`, { method: "POST", headers })).status, 503);
    assert.equal((await fetch(`${base}/community/discord`, { method: "DELETE", headers })).status, 503);
    assert.equal((await fetch(`${base}/admin/discord/sync`, { method: "POST", headers: { ...headers, "x-test-user": admin, "Content-Type": "application/json" }, body: "{}" })).status, 400);
  } finally { server.close(); await once(server, "close"); }
});
