import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { clerkClient, type ExpressRequestWithAuth } from "@clerk/express";
import { adminUserChangesTable, db, pool, usersTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import express from "express";
import adminUsersRouter from "./admin-users";
import { changeAdminUser } from "../lib/admin-users";
import {
  isContentAdmin,
  requireAuth,
  requireContentAdmin,
  resolveAuthenticatedUser,
} from "../middlewares/clerkAuthMiddleware";

const runId = crypto.randomUUID();
const ids = {
  bootstrap: `admin-bootstrap-${runId}`,
  creator: `admin-creator-${runId}`,
  target: `admin-target-${runId}`,
  other: `admin-other-${runId}`,
  spoof: `admin-spoof-${runId}`,
};
const bootstrapEmail = `bootstrap-${runId}@example.test`;
const spoofEmail = `spoof-${runId}@example.test`;
const originalGetUser = clerkClient.users.getUser.bind(clerkClient.users);
const originalGetUserList = clerkClient.users.getUserList.bind(clerkClient.users);
const previousBootstrap = process.env.PLATFORM_ADMIN_EMAILS;
const previousCreator = process.env.LEARNING_CONTENT_ADMIN_USER_IDS;

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.header("x-test-clerk-user");
    const fakeAuth = {
      userId: userId ?? null,
      sessionClaims: userId ? { userId } : null,
      sessionId: userId ? `session-${userId}` : null,
      sessionStatus: userId ? "active" : null,
      actor: null,
      tokenType: "session_token",
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      isAuthenticated: Boolean(userId),
      getToken: async () => null,
      has: () => false,
      debug: () => ({}),
    };
    (req as ExpressRequestWithAuth).auth = Object.assign(
      () => fakeAuth as ReturnType<ExpressRequestWithAuth["auth"]>,
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { log: { info() {}, warn() {}, error() {} } });
    next();
  });
  app.use(adminUsersRouter);
  app.get("/protected", requireAuth, (_req, res) => res.json({ ok: true }));
  app.get("/creator", requireAuth, requireContentAdmin, (_req, res) => res.json({ ok: true }));
  app.get("/public", async (req, res) => {
    const user = await resolveAuthenticatedUser(req);
    res.json({ personalized: Boolean(user), creator: user ? await isContentAdmin(req) : false });
  });
  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function request(baseUrl: string, path: string, userId?: string, change?: object) {
  return fetch(`${baseUrl}${path}`, {
    method: change ? "PATCH" : "GET",
    headers: {
      ...(userId ? { "x-test-clerk-user": userId } : {}),
      ...(change ? { "Content-Type": "application/json" } : {}),
    },
    ...(change ? { body: JSON.stringify(change) } : {}),
  });
}

before(async () => {
  await pool.query("select 1");
  process.env.PLATFORM_ADMIN_EMAILS = bootstrapEmail;
  process.env.LEARNING_CONTENT_ADMIN_USER_IDS = ids.creator;
  await db.insert(usersTable).values([
    { id: ids.bootstrap, email: bootstrapEmail },
    { id: ids.creator, email: `creator-${runId}@example.test` },
    { id: ids.target, email: `target-${runId}@example.test` },
    { id: ids.other, email: `other-${runId}@example.test` },
    { id: ids.spoof, email: spoofEmail },
  ]);
  clerkClient.users.getUser = (async (userId: string) => ({
    id: userId,
    primaryEmailAddressId: `email-${userId}`,
    emailAddresses: [{
      id: `email-${userId}`,
      emailAddress: userId === ids.bootstrap ? bootstrapEmail :
        userId === ids.spoof ? bootstrapEmail : `${userId}@example.test`,
      verification: { status: userId === ids.spoof ? "unverified" : "verified" },
    }],
  })) as typeof clerkClient.users.getUser;
  clerkClient.users.getUserList = (async ({ emailAddress }: { emailAddress: string[] }) => {
    const profiles = [
      { id: ids.bootstrap, externalId: null, email: bootstrapEmail, verified: true },
      { id: ids.spoof, externalId: null, email: spoofEmail, verified: false },
    ];
    const data = profiles.filter((user) => emailAddress.includes(user.email)).map((user) => ({
      id: user.id,
      externalId: user.externalId,
      emailAddresses: [{ emailAddress: user.email, verification: { status: user.verified ? "verified" : "unverified" } }],
    }));
    return { data, totalCount: data.length };
  }) as typeof clerkClient.users.getUserList;
});

after(async () => {
  clerkClient.users.getUser = originalGetUser;
  clerkClient.users.getUserList = originalGetUserList;
  if (previousBootstrap === undefined) delete process.env.PLATFORM_ADMIN_EMAILS;
  else process.env.PLATFORM_ADMIN_EMAILS = previousBootstrap;
  if (previousCreator === undefined) delete process.env.LEARNING_CONTENT_ADMIN_USER_IDS;
  else process.env.LEARNING_CONTENT_ADMIN_USER_IDS = previousCreator;
  await db.delete(adminUserChangesTable).where(inArray(adminUserChangesTable.actorUserId, Object.values(ids)));
  await db.delete(usersTable).where(inArray(usersTable.id, Object.values(ids)));
  await pool.end();
});

describe("admin user management", { concurrency: 1 }, () => {
  it("requires a separately authorized and verified administrator", async () => {
    await withServer(async (url) => {
      assert.equal((await request(url, "/admin/users")).status, 401);
      assert.equal((await request(url, "/admin/users", ids.creator)).status, 403);
      assert.equal((await request(url, "/admin/users", ids.spoof)).status, 403);
      const response = await request(url, `/admin/users?q=target-${runId}`, ids.bootstrap);
      assert.equal(response.status, 200);
      const data = await response.json() as { items: Array<{ id: string }>; total: number };
      assert.deepEqual(data.items.map((user) => user.id), [ids.target]);
      assert.equal(data.total, 1);
      const self = await request(url, `/admin/users/${ids.bootstrap}`, ids.bootstrap);
      assert.equal((await self.json() as { role: string; canManage: boolean }).role, "admin");
      assert.equal((await request(url, "/admin/users?page=0", ids.bootstrap)).status, 400);
      assert.equal((await request(url, "/admin/users?q=%25", ids.bootstrap)).status, 200);
    });
  });

  it("assigns creator/admin roles, immediately enforcing them without a new login", async () => {
    await withServer(async (url) => {
      assert.equal((await request(url, "/creator", ids.creator)).status, 200);
      let response = await request(url, `/admin/users/${ids.creator}`, ids.bootstrap, { role: "learner" });
      assert.equal(response.status, 200);
      assert.equal((await request(url, "/creator", ids.creator)).status, 403);
      response = await request(url, `/admin/users/${ids.target}`, ids.bootstrap, { role: "creator" });
      assert.equal(response.status, 200);
      assert.equal((await request(url, "/creator", ids.target)).status, 200);
      response = await request(url, `/admin/users/${ids.other}`, ids.bootstrap, { role: "admin" });
      assert.equal(response.status, 200);
      assert.equal((await request(url, "/admin/users", ids.other)).status, 200);
      assert.equal((await request(url, `/admin/users/${ids.bootstrap}`, ids.other, { role: "learner" })).status, 409);
      assert.equal((await request(url, `/admin/users/${ids.other}`, ids.other, { disabled: true })).status, 409);
      assert.equal((await request(url, `/admin/users/${ids.target}`, ids.creator, { role: "admin" })).status, 403);
    });
  });

  it("disables protected access and personal access while retaining public browsing", async () => {
    await withServer(async (url) => {
      assert.equal((await request(url, "/protected", ids.target)).status, 200);
      let response = await request(url, `/admin/users/${ids.target}`, ids.bootstrap, { disabled: true });
      assert.equal(response.status, 200);
      assert.equal((await request(url, "/protected", ids.target)).status, 403);
      assert.equal((await request(url, "/creator", ids.target)).status, 403);
      const publicResponse = await request(url, "/public", ids.target);
      assert.equal(publicResponse.status, 200);
      assert.deepEqual(await publicResponse.json(), { personalized: false, creator: false });
      response = await request(url, `/admin/users/${ids.target}`, ids.bootstrap, { disabled: false });
      assert.equal(response.status, 200);
      assert.equal((await request(url, "/protected", ids.target)).status, 200);
      const audits = await db.select().from(adminUserChangesTable)
        .where(eq(adminUserChangesTable.targetUserId, ids.target));
      assert.ok(audits.length >= 3);
    });
  });

  it("uses current verified bootstrap identity and rechecks an administrator during writes", async () => {
    await withServer(async (url) => {
      try {
        process.env.PLATFORM_ADMIN_EMAILS = spoofEmail;
        // The stored email alone must not protect an unverified or stale account.
        assert.equal((await request(url, `/admin/users/${ids.spoof}`, ids.other, { disabled: true })).status, 200);
      } finally {
        process.env.PLATFORM_ADMIN_EMAILS = bootstrapEmail;
      }
      // One DB admin can be demoted while a verified bootstrap admin remains.
      assert.equal((await request(url, `/admin/users/${ids.other}`, ids.bootstrap, { role: "learner" })).status, 200);
      await assert.rejects(
        changeAdminUser(ids.other, ids.target, { role: "learner" }),
        (error: unknown) => typeof error === "object" && error !== null &&
          "statusCode" in error && error.statusCode === 403,
      );
      assert.equal((await request(url, "/admin/users", ids.other)).status, 403);
    });
  });
});