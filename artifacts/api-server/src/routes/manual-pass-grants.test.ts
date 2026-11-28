import assert from "node:assert/strict";
import { once } from "node:events";
import express, { type Express } from "express";
import http from "node:http";
import { after, before, describe, it } from "node:test";

import { clerkClient, type ExpressRequestWithAuth } from "@clerk/express";
import {
  db,
  lifetimeEntitlementsTable,
  manualPassGrantsTable,
  pool,
  usersTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import type { IRouter } from "express";

import {
  createManualPassGrantsRouter,
} from "./manual-pass-grants";
import {
  beginManualPassGrantInvitation,
  claimPendingManualPassGrant,
  finalizeManualPassGrantInvitation,
} from "../lib/manual-pass-grants";

type MockClerkProfile = {
  id: string;
  externalId: string | null;
  primaryEmailAddressId: string;
  emailAddresses: Array<{
    id: string;
    emailAddress: string;
    verification: { status: "verified" | "unverified" };
  }>;
};

type MockClerkInvitation = {
  id: string;
  emailAddress: string;
  status: "pending" | "accepted";
  url: string;
};

const runId = crypto.randomUUID();
const adminId = `manual-grant-route-admin-${runId}`;
const nonCreatorId = `manual-grant-route-noncreator-${runId}`;
const testUserIds = new Set([adminId, nonCreatorId]);
const testEmails = new Set<string>();
const clerkProfiles = new Map<string, MockClerkProfile>();
const clerkInvitations = new Map<string, MockClerkInvitation>();
let invitationCount = 0;
let invitationListCount = 0;
let invitationError: Error | undefined;
let deliveryError: Error | undefined;
const deliveries: Array<{ email: string; url: string }> = [];
async function mockSendInvitation(input: { email: string; url: string }) {
  if (deliveryError) throw deliveryError;
  deliveries.push(input);
}
let lastInvitation: {
  emailAddress: string;
  redirectUrl?: string;
  ignoreExisting?: boolean;
  notify?: boolean;
} | undefined;
let previousAllowlist: string | undefined;
let previousPublicUrl: string | undefined;
let previousProductionFlag: string | undefined;

const usersApi = clerkClient.users as unknown as {
  getUser: (userId: string) => Promise<unknown>;
  getUserList: (params: {
    emailAddress: string[];
    limit: number;
  }) => Promise<{ data: MockClerkProfile[]; totalCount: number }>;
};
const invitationsApi = clerkClient.invitations as unknown as {
  createInvitation: (params: {
    emailAddress: string;
    redirectUrl: string;
    ignoreExisting: boolean;
    notify: boolean;
  }) => Promise<MockClerkInvitation>;
  getInvitationList: (params: {
    query: string;
  }) => Promise<{ data: MockClerkInvitation[]; totalCount: number }>;
};
const originalGetUser = usersApi.getUser.bind(clerkClient.users);
const originalGetUserList = usersApi.getUserList.bind(clerkClient.users);
const originalCreateInvitation =
  invitationsApi.createInvitation.bind(clerkClient.invitations);
const originalGetInvitationList =
  invitationsApi.getInvitationList.bind(clerkClient.invitations);

function clerkProfile(
  id: string,
  email: string,
  externalId: string | null = null,
): MockClerkProfile {
  return {
    id,
    externalId,
    primaryEmailAddressId: `email-${id}`,
    emailAddresses: [
      {
        id: `email-${id}`,
        emailAddress: email,
        verification: { status: "verified" },
      },
    ],
  };
}

async function createUser(id: string, email: string): Promise<void> {
  await db.insert(usersTable).values({ id, email });
}

async function withServer<T>(
  run: (baseUrl: string) => Promise<T>,
  router: IRouter = createManualPassGrantsRouter(
    finalizeManualPassGrantInvitation,
    mockSendInvitation,
  ),
): Promise<T> {
  const app: Express = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const clerkUserId = req.header("x-test-clerk-user");
    const fakeAuth = clerkUserId
      ? {
          userId: clerkUserId,
          sessionClaims: { userId: clerkUserId },
          sessionId: `session-${clerkUserId}`,
          sessionStatus: "active",
          actor: undefined,
          tokenType: "session_token",
          orgId: undefined,
          orgRole: undefined,
          orgSlug: undefined,
          orgPermissions: undefined,
          factorVerificationAge: null,
          isAuthenticated: true,
          getToken: async () => null,
          has: () => false,
          debug: () => ({}),
        }
      : {
          userId: null,
          sessionClaims: null,
          sessionId: null,
          sessionStatus: null,
          actor: null,
          tokenType: "session_token",
          orgId: null,
          orgRole: null,
          orgSlug: null,
          orgPermissions: null,
          factorVerificationAge: null,
          isAuthenticated: false,
          getToken: async () => null,
          has: () => false,
          debug: () => ({}),
        };
    const authHandler = Object.assign(
      () => fakeAuth as ReturnType<ExpressRequestWithAuth["auth"]>,
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as ExpressRequestWithAuth).auth = authHandler;
    Object.assign(req, { log: { warn() {}, error() {} } });
    next();
  });
  app.use(router);

  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function postGrant(
  baseUrl: string,
  clerkUserId: string,
  email: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}/creator/learning-pass/grants`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-test-clerk-user": clerkUserId,
    },
    body: JSON.stringify({ email }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

before(async () => {
  await pool.query("select 1");
  previousAllowlist = process.env.LEARNING_CONTENT_ADMIN_USER_IDS;
  previousPublicUrl = process.env.LEARNING_PASS_PUBLIC_URL;
  previousProductionFlag = process.env.MIDTRANS_IS_PRODUCTION;
  process.env.LEARNING_CONTENT_ADMIN_USER_IDS = adminId;
  process.env.LEARNING_PASS_PUBLIC_URL = "https://learning.example.test";
  process.env.MIDTRANS_IS_PRODUCTION = "true";

  clerkProfiles.set(adminId, clerkProfile(adminId, `${adminId}@example.test`));
  clerkProfiles.set(
    nonCreatorId,
    clerkProfile(nonCreatorId, `${nonCreatorId}@example.test`),
  );
  await createUser(adminId, `${adminId}@example.test`);
  await createUser(nonCreatorId, `${nonCreatorId}@example.test`);

  usersApi.getUser = async (userId) => {
    const profile = clerkProfiles.get(userId);
    if (!profile) throw new Error("Unexpected mocked Clerk getUser lookup");
    return profile;
  };
  usersApi.getUserList = async ({ emailAddress }) => {
    const data = [...clerkProfiles.values()].filter((profile) =>
      profile.emailAddresses.some((address) =>
        emailAddress.includes(address.emailAddress.toLowerCase()),
      ),
    );
    return { data, totalCount: data.length };
  };
  invitationsApi.createInvitation = async (input) => {
    invitationCount += 1;
    lastInvitation = input;
    if (invitationError) throw invitationError;
    const id = `mock-invitation-${runId}-${invitationCount}`;
    const invitation: MockClerkInvitation = {
      id,
      emailAddress: input.emailAddress,
      status: "pending",
      url: `https://clerk.example.test/v1/tickets/accept?ticket=${id}`,
    };
    clerkInvitations.set(id, invitation);
    return invitation;
  };
  invitationsApi.getInvitationList = async ({ query }) => {
    invitationListCount += 1;
    const data = [...clerkInvitations.values()].filter(
      (invitation) =>
        invitation.emailAddress.toLowerCase() === query.toLowerCase(),
    );
    return { data, totalCount: data.length };
  };
});

after(async () => {
  usersApi.getUser = originalGetUser;
  usersApi.getUserList = originalGetUserList;
  invitationsApi.createInvitation = originalCreateInvitation;
  invitationsApi.getInvitationList = originalGetInvitationList;
  if (previousAllowlist === undefined) {
    delete process.env.LEARNING_CONTENT_ADMIN_USER_IDS;
  } else {
    process.env.LEARNING_CONTENT_ADMIN_USER_IDS = previousAllowlist;
  }
  if (previousPublicUrl === undefined) {
    delete process.env.LEARNING_PASS_PUBLIC_URL;
  } else {
    process.env.LEARNING_PASS_PUBLIC_URL = previousPublicUrl;
  }
  if (previousProductionFlag === undefined) {
    delete process.env.MIDTRANS_IS_PRODUCTION;
  } else {
    process.env.MIDTRANS_IS_PRODUCTION = previousProductionFlag;
  }
  for (const email of testEmails) {
    await db
      .delete(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email));
  }
  for (const userId of testUserIds) {
    await db.delete(usersTable).where(eq(usersTable.id, userId));
  }
  await pool.end();
});

describe("creator manual Learning Pass grant routes", { concurrency: 1 }, () => {
  it("returns 401 without an authenticated Clerk session", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/creator/learning-pass/grants`);
      assert.equal(response.status, 401);
    });
  });

  it("returns 403 for an authenticated non-creator", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/creator/learning-pass/grants`,
        { headers: { "x-test-clerk-user": nonCreatorId } },
      );
      assert.equal(response.status, 403);
    });
  });

  it("grants an existing Clerk account only after matching its verified email", async () => {
    const externalId = `manual-grant-route-local-${runId}`;
    const email = `existing-${runId}@example.test`;
    testEmails.add(email);
    testUserIds.add(externalId);
    await createUser(externalId, email);
    const targetClerkId = `clerk-existing-${runId}`;
    clerkProfiles.set(targetClerkId, clerkProfile(targetClerkId, email, externalId));

    await withServer(async (baseUrl) => {
      const result = await postGrant(baseUrl, adminId, `  ${email.toUpperCase()} `);
      assert.equal(result.status, 201);
      assert.equal(result.body.email, email);
      assert.equal(result.body.status, "active");
      assert.equal(typeof result.body.activatedAt, "string");
    });

    const [grant] = await db
      .select()
      .from(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email))
      .limit(1);
    const [entitlement] = await db
      .select()
      .from(lifetimeEntitlementsTable)
      .where(eq(lifetimeEntitlementsTable.userId, externalId))
      .limit(1);
    assert.equal(grant?.userId, externalId);
    assert.equal(entitlement?.provider, "admin_grant");
    assert.equal(
      entitlement?.providerReference,
      `manual-pass-grant:${grant?.id}`,
    );
  });

  it("sends a branded invitation only through Postale before finalizing a pending grant", async () => {
    const email = `invite-${runId}@example.test`;
    testEmails.add(email);
    const startingInvitationCount = invitationCount;
    const startingDeliveryCount = deliveries.length;

    await withServer(async (baseUrl) => {
      const created = await postGrant(baseUrl, adminId, email);
      assert.equal(created.status, 201);
      assert.equal(created.body.status, "pending");
      assert.equal(created.body.activatedAt, null);
      assert.equal(invitationCount, startingInvitationCount + 1);
      assert.equal(lastInvitation?.emailAddress, email);
      assert.equal(lastInvitation?.redirectUrl, "https://learning.example.test/sign-up?returnTo=%2Flearning-pass");
      assert.equal(lastInvitation?.ignoreExisting, false);
      assert.equal(lastInvitation?.notify, false);
      assert.equal(deliveries.length, startingDeliveryCount + 1);
      assert.equal(deliveries.at(-1)?.email, email);
      assert.match(deliveries.at(-1)?.url ?? "", /^https:\/\/clerk\.example\.test\/v1\/tickets\/accept/);

      const duplicate = await postGrant(baseUrl, adminId, email);
      assert.equal(duplicate.status, 409);
      assert.equal(invitationCount, startingInvitationCount + 1);
    });

    const [grant] = await db
      .select()
      .from(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email))
      .limit(1);
    assert.equal(grant?.status, "pending");
    assert.equal(grant?.userId, null);
    assert.ok(grant?.invitationEmailSentAt);
  });

  it("recovers a Clerk-accepted invite after grant finalization failed", async () => {
    const email = `recover-invite-${runId}@example.test`;
    testEmails.add(email);
    const startingInvitationCount = invitationCount;
    const startingInvitationListCount = invitationListCount;
    const startingDeliveryCount = deliveries.length;
    let failFinalization = true;
    const router = createManualPassGrantsRouter(
      async (input) => {
        if (failFinalization) {
          failFinalization = false;
          throw new Error("simulated DB failure after Clerk accepted invite");
        }
        return finalizeManualPassGrantInvitation(input);
      },
      mockSendInvitation,
    );

    await withServer(async (baseUrl) => {
      const firstAttempt = await postGrant(baseUrl, adminId, email);
      assert.equal(firstAttempt.status, 503);
      assert.equal(invitationCount, startingInvitationCount + 1);
      assert.equal(deliveries.length, startingDeliveryCount);

      const [intent] = await db
        .select()
        .from(manualPassGrantsTable)
        .where(eq(manualPassGrantsTable.email, email))
        .limit(1);
      assert.equal(intent?.status, "preparing");
      assert.equal(intent?.clerkInvitationId, null);

      const retry = await postGrant(baseUrl, adminId, email);
      assert.equal(retry.status, 201);
      assert.equal(retry.body.status, "pending");
      assert.equal(retry.body.email, email);
      assert.equal(invitationCount, startingInvitationCount + 1);
      assert.equal(invitationListCount, startingInvitationListCount + 1);
      assert.equal(deliveries.length, startingDeliveryCount + 1);

      const publicList = await fetch(`${baseUrl}/creator/learning-pass/grants`, {
        headers: { "x-test-clerk-user": adminId },
      });
      assert.equal(publicList.status, 200);
      const grants = (await publicList.json()) as Array<{ email: string }>;
      assert.ok(grants.some((grant) => grant.email === email));
    }, router);

    const [recovered] = await db
      .select()
      .from(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email))
      .limit(1);
    assert.equal(recovered?.status, "pending");
    assert.match(recovered?.clerkInvitationId ?? "", /^mock-invitation-/);
  });

  it("leaves a non-claimable preparing intent when Clerk invitation creation fails", async () => {
    const email = `invite-failure-${runId}@example.test`;
    testEmails.add(email);
    invitationError = new Error("mock Clerk invitation failure");

    try {
      await withServer(async (baseUrl) => {
        const result = await postGrant(baseUrl, adminId, email);
        assert.equal(result.status, 503);
      });
    } finally {
      invitationError = undefined;
    }

    const [grant] = await db
      .select()
      .from(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email))
      .limit(1);
    assert.equal(grant?.status, "preparing");
    assert.equal(grant?.clerkInvitationId, null);
    assert.equal(await claimPendingManualPassGrant(adminId, email), false);
    const [entitlement] = await db
      .select({ id: lifetimeEntitlementsTable.id })
      .from(lifetimeEntitlementsTable)
      .where(eq(lifetimeEntitlementsTable.userId, adminId))
      .limit(1);
    assert.equal(entitlement, undefined);

    await withServer(async (baseUrl) => {
      const publicList = await fetch(`${baseUrl}/creator/learning-pass/grants`, {
        headers: { "x-test-clerk-user": adminId },
      });
      assert.equal(publicList.status, 200);
      const grants = (await publicList.json()) as Array<{ email: string }>;
      assert.equal(grants.some((entry) => entry.email === email), false);
    });
  });

  it("retries Postale delivery without creating a second Clerk invitation", async () => {
    const email = `retry-delivery-${runId}@example.test`;
    testEmails.add(email);
    const startingInvitationCount = invitationCount;
    const startingDeliveryCount = deliveries.length;
    deliveryError = new Error("simulated SMTP failure");
    try {
      await withServer(async (baseUrl) => {
        const first = await postGrant(baseUrl, adminId, email);
        assert.equal(first.status, 503);
        assert.equal(invitationCount, startingInvitationCount + 1);
        const [intent] = await db
          .select()
          .from(manualPassGrantsTable)
          .where(eq(manualPassGrantsTable.email, email))
          .limit(1);
        assert.equal(intent?.status, "pending");
        assert.equal(intent?.invitationEmailSentAt, null);
        assert.equal(deliveries.length, startingDeliveryCount);

        deliveryError = undefined;
        const retried = await postGrant(baseUrl, adminId, email);
        assert.equal(retried.status, 200);
        assert.equal(retried.body.status, "pending");
        assert.equal(invitationCount, startingInvitationCount + 1);
        assert.equal(deliveries.length, startingDeliveryCount + 1);
        const [sent] = await db
          .select()
          .from(manualPassGrantsTable)
          .where(eq(manualPassGrantsTable.email, email))
          .limit(1);
        assert.ok(sent?.invitationEmailSentAt);

        const duplicate = await postGrant(baseUrl, adminId, email);
        assert.equal(duplicate.status, 409);
        assert.equal(deliveries.length, startingDeliveryCount + 1);
      });
    } finally {
      deliveryError = undefined;
    }
  });

  it("keeps a recipient's pass claimable if SMTP fails after accepting mail", async () => {
    const email = `ambiguous-delivery-${runId}@example.test`;
    const recipientId = `ambiguous-recipient-${runId}`;
    testEmails.add(email);
    testUserIds.add(recipientId);
    await createUser(recipientId, email);
    deliveryError = new Error("simulated lost SMTP acknowledgement");
    try {
      await withServer(async (baseUrl) => {
        const attempt = await postGrant(baseUrl, adminId, email);
        assert.equal(attempt.status, 503);
        const [grant] = await db
          .select()
          .from(manualPassGrantsTable)
          .where(eq(manualPassGrantsTable.email, email))
          .limit(1);
        assert.equal(grant?.status, "pending");
        assert.equal(grant?.invitationEmailSentAt, null);
        // The real auth middleware verifies Clerk email before calling this.
        assert.equal(await claimPendingManualPassGrant(recipientId, email), true);
        const [claimed] = await db
          .select()
          .from(manualPassGrantsTable)
          .where(eq(manualPassGrantsTable.email, email))
          .limit(1);
        assert.equal(claimed?.status, "active");
      });
    } finally {
      deliveryError = undefined;
    }
  });

  it("can send a branded email for a legacy pending Clerk invitation", async () => {
    const email = `legacy-invite-${runId}@example.test`;
    testEmails.add(email);
    const invitationId = `legacy-clerk-${runId}`;
    const startingDeliveryCount = deliveries.length;
    const startingInvitationCount = invitationCount;
    await beginManualPassGrantInvitation({ email, createdByUserId: adminId });
    await finalizeManualPassGrantInvitation({ email, clerkInvitationId: invitationId });
    clerkInvitations.set(invitationId, {
      id: invitationId,
      emailAddress: email,
      status: "pending",
      url: `https://clerk.example.test/v1/tickets/accept?ticket=${invitationId}`,
    });

    await withServer(async (baseUrl) => {
      const sent = await postGrant(baseUrl, adminId, email);
      assert.equal(sent.status, 200);
      assert.equal(sent.body.status, "pending");
      assert.equal(deliveries.length, startingDeliveryCount + 1);
      assert.equal(invitationCount, startingInvitationCount);
      const duplicate = await postGrant(baseUrl, adminId, email);
      assert.equal(duplicate.status, 409);
    });
  });
});