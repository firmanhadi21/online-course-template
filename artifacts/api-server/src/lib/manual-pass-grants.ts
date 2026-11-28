import {
  db,
  learningPassPaymentsTable,
  lifetimeEntitlementsTable,
  manualPassGrantsTable,
  pool,
  usersTable,
  type ManualPassGrant,
} from "@workspace/db";
import { and, eq, isNull, sql } from "drizzle-orm";

const emailPattern =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i;

export function normalizeManualPassGrantEmail(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized.length > 320 || !emailPattern.test(normalized)) {
    throw new ManualPassGrantError("invalid_email", 400);
  }
  return normalized;
}

export class ManualPassGrantError extends Error {
  constructor(
    readonly code:
      | "invalid_email"
      | "duplicate"
      | "active"
      | "pending_payment"
      | "user_mapping_conflict",
    readonly statusCode: number,
  ) {
    super(code);
  }
}

export async function findManualPassGrantForEmail(
  email: string,
): Promise<ManualPassGrant | undefined> {
  const normalized = normalizeManualPassGrantEmail(email);
  const [grant] = await db
    .select()
    .from(manualPassGrantsTable)
    .where(eq(manualPassGrantsTable.email, normalized))
    .limit(1);
  return grant;
}

export async function beginManualPassGrantInvitation(input: {
  email: string;
  createdByUserId: string;
}): Promise<ManualPassGrant> {
  const email = normalizeManualPassGrantEmail(input.email);
  const [grant] = await db
    .insert(manualPassGrantsTable)
    .values({
      email,
      createdByUserId: input.createdByUserId,
      status: "preparing",
    })
    .returning();
  if (!grant) throw new Error("Manual grant intent insert returned no row");
  return grant;
}

export async function finalizeManualPassGrantInvitation(input: {
  email: string;
  clerkInvitationId: string;
}): Promise<ManualPassGrant> {
  const email = normalizeManualPassGrantEmail(input.email);
  const [grant] = await db
    .update(manualPassGrantsTable)
    .set({
      status: "pending",
      clerkInvitationId: input.clerkInvitationId,
    })
    .where(
      and(
        eq(manualPassGrantsTable.email, email),
        eq(manualPassGrantsTable.status, "preparing"),
      ),
    )
    .returning();
  if (grant) return grant;

  // Safe idempotent completion if a prior response was lost after commit.
  const existing = await findManualPassGrantForEmail(email);
  if (
    existing?.status === "pending" &&
    existing.clerkInvitationId === input.clerkInvitationId
  ) {
    return existing;
  }
  throw new Error("Manual grant invitation intent is no longer preparing");
}

export async function markManualPassInvitationEmailSent(input: {
  email: string;
  clerkInvitationId: string;
}): Promise<void> {
  const [grant] = await db
    .update(manualPassGrantsTable)
    .set({ invitationEmailSentAt: new Date() })
    .where(
      and(
        eq(manualPassGrantsTable.email, normalizeManualPassGrantEmail(input.email)),
        eq(manualPassGrantsTable.clerkInvitationId, input.clerkInvitationId),
        isNull(manualPassGrantsTable.invitationEmailSentAt),
      ),
    )
    .returning({ id: manualPassGrantsTable.id });
  if (!grant) throw new Error("Invitation email delivery could not be recorded");
}

export async function discardPreparingManualPassGrant(
  email: string,
): Promise<void> {
  await db
    .delete(manualPassGrantsTable)
    .where(
      and(
        eq(manualPassGrantsTable.email, normalizeManualPassGrantEmail(email)),
        eq(manualPassGrantsTable.status, "preparing"),
      ),
    );
}

/**
 * Serialize grant creation by normalized email, including the external
 * Clerk invitation call. The lock is released even when Clerk rejects it.
 */
export async function withManualGrantEmailLock<T>(
  email: string,
  operation: () => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const lockKey = `manual-pass-grant:${email}`;
  try {
    await client.query("select pg_advisory_lock(hashtext($1))", [lockKey]);
    return await operation();
  } finally {
    try {
      await client.query("select pg_advisory_unlock(hashtext($1))", [lockKey]);
    } finally {
      client.release();
    }
  }
}

async function grantToUser(
  userId: string,
  email: string,
  createdByUserId: string,
): Promise<ManualPassGrant> {
  return db.transaction(async (tx) => {
    // Checkout reservations use this same user-scoped advisory lock.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);

    const [priorGrant] = await tx
      .select({ id: manualPassGrantsTable.id })
      .from(manualPassGrantsTable)
      .where(eq(manualPassGrantsTable.email, email))
      .limit(1);
    if (priorGrant) throw new ManualPassGrantError("duplicate", 409);

    const [pendingPayment] = await tx
      .select({ id: learningPassPaymentsTable.id })
      .from(learningPassPaymentsTable)
      .where(
        and(
          eq(learningPassPaymentsTable.userId, userId),
          sql`${learningPassPaymentsTable.status} in ('creating', 'pending')`,
        ),
      )
      .for("update")
      .limit(1);
    if (pendingPayment) {
      throw new ManualPassGrantError("pending_payment", 409);
    }

    const [activeEntitlement] = await tx
      .select({ id: lifetimeEntitlementsTable.id })
      .from(lifetimeEntitlementsTable)
      .where(
        and(
          eq(lifetimeEntitlementsTable.userId, userId),
          eq(lifetimeEntitlementsTable.status, "active"),
        ),
      )
      .limit(1);
    if (activeEntitlement) throw new ManualPassGrantError("active", 409);

    const now = new Date();
    const [grant] = await tx
      .insert(manualPassGrantsTable)
      .values({
        email,
        userId,
        createdByUserId,
        status: "active",
        activatedAt: now,
      })
      .returning();
    if (!grant) throw new Error("Manual grant insert returned no row");

    await tx
      .insert(lifetimeEntitlementsTable)
      .values({
        userId,
        status: "active",
        provider: "admin_grant",
        providerReference: `manual-pass-grant:${grant.id}`,
        activatedAt: now,
        revokedAt: null,
      })
      .onConflictDoUpdate({
        target: lifetimeEntitlementsTable.userId,
        set: {
          status: "active",
          provider: "admin_grant",
          providerReference: `manual-pass-grant:${grant.id}`,
          activatedAt: now,
          revokedAt: null,
          updatedAt: now,
        },
      });

    return grant;
  });
}

export async function createActiveManualPassGrant(input: {
  email: string;
  userId: string;
  createdByUserId: string;
}): Promise<ManualPassGrant> {
  return grantToUser(
    input.userId,
    normalizeManualPassGrantEmail(input.email),
    input.createdByUserId,
  );
}

export async function recordPendingManualPassGrant(input: {
  email: string;
  createdByUserId: string;
  clerkInvitationId: string;
}): Promise<ManualPassGrant> {
  const email = normalizeManualPassGrantEmail(input.email);
  const [grant] = await db
    .insert(manualPassGrantsTable)
    .values({
      email,
      createdByUserId: input.createdByUserId,
      clerkInvitationId: input.clerkInvitationId,
      status: "pending",
    })
    .returning();
  if (!grant) throw new Error("Manual grant insert returned no row");
  return grant;
}

export async function hasManualPassGrantForEmail(email: string): Promise<boolean> {
  const [grant] = await db
    .select({ id: manualPassGrantsTable.id })
    .from(manualPassGrantsTable)
    .where(
      and(
        eq(manualPassGrantsTable.email, normalizeManualPassGrantEmail(email)),
        sql`${manualPassGrantsTable.status} in ('pending', 'active')`,
      ),
    )
    .limit(1);
  return Boolean(grant);
}

/**
 * Claims an invitation only from a verified Clerk profile fetched for the
 * current authenticated session. Client-provided email is never accepted.
 */
export async function claimPendingManualPassGrant(
  userId: string,
  verifiedEmail: string | undefined,
): Promise<boolean> {
  if (!verifiedEmail) return false;
  const email = normalizeManualPassGrantEmail(verifiedEmail);

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);

    const [grant] = await tx
      .select()
      .from(manualPassGrantsTable)
      .where(
        and(
          eq(manualPassGrantsTable.email, email),
          eq(manualPassGrantsTable.status, "pending"),
        ),
      )
      .for("update")
      .limit(1);
    if (!grant) return false;

    // Lock unresolved orders while inspecting them, so a concurrent Midtrans
    // settlement cannot be overwritten after this check.
    const [pendingPayment] = await tx
      .select({ id: learningPassPaymentsTable.id })
      .from(learningPassPaymentsTable)
      .where(
        and(
          eq(learningPassPaymentsTable.userId, userId),
          sql`${learningPassPaymentsTable.status} in ('creating', 'pending')`,
        ),
      )
      .for("update")
      .limit(1);
    if (pendingPayment) return false;

    const now = new Date();
    await tx
      .insert(lifetimeEntitlementsTable)
      .values({
        userId,
        status: "active",
        provider: "admin_grant",
        providerReference: `manual-pass-grant:${grant.id}`,
        activatedAt: now,
        revokedAt: null,
      })
      .onConflictDoUpdate({
        target: lifetimeEntitlementsTable.userId,
        set: {
          status: "active",
          provider: "admin_grant",
          providerReference: `manual-pass-grant:${grant.id}`,
          activatedAt: now,
          revokedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .update(manualPassGrantsTable)
      .set({ status: "active", userId, activatedAt: now })
      .where(
        and(
          eq(manualPassGrantsTable.id, grant.id),
          eq(manualPassGrantsTable.status, "pending"),
        ),
      );
    return true;
  });
}

export async function listManualPassGrants(): Promise<ManualPassGrant[]> {
  return db
    .select()
    .from(manualPassGrantsTable)
    .where(sql`${manualPassGrantsTable.status} in ('pending', 'active')`)
    .orderBy(sql`${manualPassGrantsTable.createdAt} desc`);
}

export async function findLocalUserForClerkIdentity(input: {
  externalId: string | null;
  clerkUserId: string;
  verifiedEmail: string;
}): Promise<string> {
  const candidates = [
    ...new Set(
      [input.externalId, input.clerkUserId].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
  for (const candidate of candidates) {
    const [user] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, candidate))
      .limit(1);
    if (user) return user.id;
  }

  // This profile was found through Clerk's live, verified-email lookup.
  // Provisioning is safe under the Clerk ID bridge; email is not used as an
  // alternate local identity key.
  const localId = candidates[0];
  if (!localId) throw new ManualPassGrantError("user_mapping_conflict", 409);
  const [inserted] = await db
    .insert(usersTable)
    .values({ id: localId, email: input.verifiedEmail })
    .onConflictDoNothing()
    .returning({ id: usersTable.id });
  if (inserted) return inserted.id;

  for (const candidate of candidates) {
    const [user] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, candidate))
      .limit(1);
    if (user) return user.id;
  }
  throw new ManualPassGrantError("user_mapping_conflict", 409);
}