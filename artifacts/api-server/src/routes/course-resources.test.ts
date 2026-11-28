import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { clerkClient, type ExpressRequestWithAuth } from "@clerk/express";
import { db, learningContentTable, pool, usersTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import express from "express";
import { removeStoredCourseResourceFiles } from "../lib/course-resource-storage";
import courseResourcesRouter from "./course-resources";

const runId = crypto.randomUUID();
const creatorId = `resource-creator-${runId}`;
const learnerId = `resource-learner-${runId}`;
const freeSlug = `resource-free-${runId}`;
const exclusiveSlug = `resource-exclusive-${runId}`;
const originalGetUser = clerkClient.users.getUser.bind(clerkClient.users);
const previousCreatorIds = process.env.LEARNING_CONTENT_ADMIN_USER_IDS;

function course(slug: string, accessLevel: "free" | "exclusive"): typeof learningContentTable.$inferInsert {
  return {
    slug, accessLevel, title: "Resource test course",
    shortDescription: "Resource test", description: "Resource test course",
    type: "course", topic: "Testing", language: "English",
    difficulty: "beginner", estimatedTime: "15 min", outcomes: [],
    featured: false, accent: "blue", status: "published", modules: [], sortOrder: 0,
  };
}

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
      actor: null, tokenType: "session_token", orgId: null, orgRole: null,
      orgSlug: null, orgPermissions: null, factorVerificationAge: null,
      isAuthenticated: Boolean(userId), getToken: async () => null,
      has: () => false, debug: () => ({}),
    };
    (req as ExpressRequestWithAuth).auth = Object.assign(
      () => fakeAuth as ReturnType<ExpressRequestWithAuth["auth"]>,
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { log: { info() {}, warn() {}, error() {} } });
    next();
  });
  app.use(courseResourcesRouter);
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

function request(baseUrl: string, path: string, userId?: string, method = "GET", body?: object) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(userId ? { "x-test-clerk-user": userId } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

before(async () => {
  await pool.query("select 1");
  process.env.LEARNING_CONTENT_ADMIN_USER_IDS = creatorId;
  await db.insert(usersTable).values([{ id: creatorId }, { id: learnerId }]);
  await db.insert(learningContentTable).values([
    course(freeSlug, "free"), course(exclusiveSlug, "exclusive"),
  ]);
  clerkClient.users.getUser = (async (userId: string) => ({
    id: userId,
    primaryEmailAddressId: `email-${userId}`,
    emailAddresses: [{
      id: `email-${userId}`, emailAddress: `${userId}@example.test`,
      verification: { status: "verified" },
    }],
  })) as typeof clerkClient.users.getUser;
});

after(async () => {
  clerkClient.users.getUser = originalGetUser;
  if (previousCreatorIds === undefined) delete process.env.LEARNING_CONTENT_ADMIN_USER_IDS;
  else process.env.LEARNING_CONTENT_ADMIN_USER_IDS = previousCreatorIds;
  await db.delete(learningContentTable).where(inArray(learningContentTable.slug, [freeSlug, exclusiveSlug]));
  await db.delete(usersTable).where(inArray(usersTable.id, [creatorId, learnerId]));
  await pool.end();
});

describe("linked course data", { concurrency: 1 }, () => {
  it("restricts creation to creators and rejects unsafe or malformed URLs", async () => {
    await withServer(async (url) => {
      const path = `/creator/courses/${freeSlug}/resources/links`;
      const valid = { title: "Dataset", externalUrl: "https://example.org/data.csv" };
      assert.equal((await request(url, path, undefined, "POST", valid)).status, 401);
      assert.equal((await request(url, path, learnerId, "POST", valid)).status, 403);
      for (const externalUrl of [
        "http://example.org/data", "javascript:alert(1)",
        "https://user:password@example.org/data", "https://example.org/path with spaces",
        "https://example.org/\nother",
      ]) {
        assert.equal((await request(url, path, creatorId, "POST",
          { title: "Dataset", externalUrl })).status, 400);
      }
      assert.equal((await request(url, path, creatorId, "POST",
        { title: "  ", externalUrl: valid.externalUrl })).status, 400);
    });
  });

  it("shows links only to eligible learners and removes links without storage deletion", async () => {
    await withServer(async (url) => {
      const path = `/creator/courses/${freeSlug}/resources/links`;
      const created = await request(url, path, creatorId, "POST", {
        title: "Dataset latihan", description: "Data eksternal",
        externalUrl: "https://example.org/data.csv?version=1",
      });
      assert.equal(created.status, 201);
      const link = await created.json() as {
        id: string; kind: string; externalUrl: string;
        downloadUrl: string | null; fileName: string | null; status: string;
      };
      assert.equal(link.kind, "link");
      assert.equal(link.status, "ready");
      assert.equal(link.externalUrl, "https://example.org/data.csv?version=1");
      assert.equal(link.downloadUrl, null);
      assert.equal(link.fileName, null);
      const publicPath = `/courses/${freeSlug}/resources`;
      assert.equal((await request(url, publicPath)).status, 404);
      const learnerList = await request(url, publicPath, learnerId);
      assert.equal(learnerList.status, 200);
      assert.deepEqual((await learnerList.json() as Array<{ id: string }>).map((item) => item.id), [link.id]);
      assert.equal((await request(url, `/course-resources/${link.id}/download`, learnerId)).status, 404);
      assert.equal((await request(url, `/creator/courses/${freeSlug}/resources/${link.id}/complete`,
        creatorId, "POST")).status, 404);
      assert.equal((await request(url, `/creator/courses/${freeSlug}/resources/${link.id}`,
        learnerId, "DELETE")).status, 403);
      assert.equal((await request(url, `/creator/courses/${freeSlug}/resources/${link.id}`,
        creatorId, "DELETE")).status, 204);
      assert.deepEqual(await (await request(url, publicPath, learnerId)).json(), []);
    });
  });

  it("does not expose an exclusive-course data link to a learner without a pass", async () => {
    await withServer(async (url) => {
      const created = await request(url, `/creator/courses/${exclusiveSlug}/resources/links`,
        creatorId, "POST", { title: "Restricted dataset", externalUrl: "https://example.org/restricted" });
      assert.equal(created.status, 201);
      // Deleting a course's stored files must not try to delete an external URL from App Storage.
      await removeStoredCourseResourceFiles(exclusiveSlug);
      assert.equal((await request(url, `/courses/${exclusiveSlug}/resources`, learnerId)).status, 404);
      assert.equal((await request(url, `/courses/${exclusiveSlug}/resources`, creatorId)).status, 200);
    });
  });
});