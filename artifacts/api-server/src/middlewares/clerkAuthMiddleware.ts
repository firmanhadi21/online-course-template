import { clerkClient, getAuth } from "@clerk/express";
import { db, usersTable, type User } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";

import { getVerifiedPrimaryEmail, hasVerifiedAllowedEmail } from "../lib/content-admin";
import { claimPendingManualPassGrant } from "../lib/manual-pass-grants";
import { logger } from "../lib/logger";
import { m } from "../lib/i18n";

declare global {
  namespace Express {
    interface Request {
      dbUser?: User;
      accountDisabled?: boolean;
    }
  }
}

class AccountProvisionError extends Error {}

/**
 * Requires a verified Clerk session and resolves it to the app's local user.
 *
 * setupClerkWhitelabelAuth configures sessionClaims.userId as the local ID
 * bridge: Clerk externalId (the original subject) for migrated users and the
 * Clerk-native ID for new users. The fallback only protects standard new
 * Clerk sessions if that managed claim is temporarily unavailable.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const dbUser = await resolveAuthenticatedUser(req);
    if (!dbUser) {
      res.status(req.accountDisabled ? 403 : 401).json({
        error: req.accountDisabled ? m("auth.accountDisabled") : m("auth.signInRequired"),
      });
      return;
    }

    req.dbUser = dbUser;
    next();
  } catch (error) {
    if (error instanceof AccountProvisionError) {
      res.status(401).json({ error: m("auth.accountSetupFailed") });
      return;
    }
    next(error);
  }
}

/**
 * Fetches the buyer's verified email from Clerk. Best-effort: a Clerk API
 * hiccup must never block sign-in, so failures return undefined instead of
 * throwing. `rawClerkUserId` is `auth.userId` -- the Clerk ID for the
 * session actually presenting credentials right now -- not the locally
 * bridged `sessionClaims.userId`, which for a migrated account can be an
 * older external ID Clerk's API does not recognize.
 */
async function fetchVerifiedClerkEmail(rawClerkUserId: string): Promise<string | undefined> {
  try {
    const clerkUser = await clerkClient.users.getUser(rawClerkUserId);
    return getVerifiedPrimaryEmail(clerkUser);
  } catch (error) {
    logger.warn({ err: error }, "Failed to fetch Clerk user profile for email backfill");
    return undefined;
  }
}

async function claimPendingGrantsForClerkSession(
  localUserId: string,
  rawClerkUserId: string,
): Promise<void> {
  try {
    const clerkUser = await clerkClient.users.getUser(rawClerkUserId);
    const verifiedEmails = clerkUser.emailAddresses
      .filter((address) => address.verification?.status === "verified")
      .map((address) => address.emailAddress);
    for (const email of verifiedEmails) {
      await claimPendingManualPassGrant(localUserId, email);
    }
  } catch (error) {
    // Grant claiming is retried on a later authenticated request; a transient
    // Clerk/DB failure must not prevent an otherwise valid sign-in.
    logger.warn({ err: error }, "Could not claim pending Learning Pass grant");
  }
}

/**
 * Provisions the local user row for `userId` if it doesn't exist yet, and
 * captures/backfills its email from Clerk along the way. Exported (and
 * dependency-injected on the email fetch) so tests can exercise the real
 * provisioning/backfill logic against the real database without a live
 * Clerk connection.
 */
export async function resolveLocalUser(
  userId: string,
  rawClerkUserId: string | undefined,
  fetchVerifiedEmail: (clerkUserId: string) => Promise<string | undefined> = fetchVerifiedClerkEmail,
): Promise<User | undefined> {
  let [dbUser] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);

  if (!dbUser) {
    // Buyer notifications (payment confirmations, etc.) depend on
    // users.email being populated, so capture it up front for every newly
    // provisioned account instead of leaving it null indefinitely.
    const email = rawClerkUserId ? await fetchVerifiedEmail(rawClerkUserId) : undefined;
    const [inserted] = await db
      .insert(usersTable)
      .values({ id: userId, email })
      .onConflictDoNothing()
      .returning();
    dbUser =
      inserted ??
      (
        await db
          .select()
          .from(usersTable)
          .where(eq(usersTable.id, userId))
          .limit(1)
      )[0];
  } else if (!dbUser.email && rawClerkUserId) {
    // Backfill accounts provisioned before email capture existed, or ones
    // where the initial Clerk fetch above failed transiently.
    const email = await fetchVerifiedEmail(rawClerkUserId);
    if (email) {
      const [updated] = await db
        .update(usersTable)
        .set({ email })
        .where(eq(usersTable.id, userId))
        .returning();
      if (updated) dbUser = updated;
    }
  }

  return dbUser;
}

export async function resolveAuthenticatedUser(
  req: Request,
): Promise<User | undefined> {
  const auth = getAuth(req);
  const userId = auth.sessionClaims?.userId || auth.userId;

  if (typeof userId !== "string" || userId.length === 0) {
    return undefined;
  }

  const rawClerkUserId = typeof auth.userId === "string" ? auth.userId : undefined;
  const dbUser = await resolveLocalUser(userId, rawClerkUserId);

  if (!dbUser) {
    throw new AccountProvisionError();
  }
  if (dbUser.disabledAt) {
    // Optional-auth catalogue requests remain public, but must not give this
    // session personalized access or claim a pending grant.
    req.accountDisabled = true;
    return undefined;
  }

  if (rawClerkUserId) {
    await claimPendingGrantsForClerkSession(dbUser.id, rawClerkUserId);
  }

  req.dbUser = dbUser;
  return dbUser;
}

function splitAllowlist(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function getCurrentBootstrapAdminIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const email of splitAllowlist(process.env.PLATFORM_ADMIN_EMAILS)) {
    const response = await clerkClient.users.getUserList({ emailAddress: [email], limit: 20 });
    for (const clerkUser of response.data) {
      if (hasVerifiedAllowedEmail(clerkUser.emailAddresses, new Set([email]))) {
        ids.add(clerkUser.id);
        if (clerkUser.externalId) ids.add(clerkUser.externalId);
      }
    }
  }
  return ids;
}

export function isLegacyCreatorAccount(user: User): boolean {
  return splitAllowlist(process.env.LEARNING_CONTENT_ADMIN_USER_IDS).has(user.id.toLowerCase()) ||
    Boolean(user.email && splitAllowlist(process.env.LEARNING_CONTENT_ADMIN_EMAILS).has(user.email.toLowerCase()));
}

export async function isPlatformAdmin(req: Request): Promise<boolean> {
  if (!req.dbUser || req.dbUser.disabledAt) return false;
  if (req.dbUser.role === "admin") return true;
  const allowedEmails = splitAllowlist(process.env.PLATFORM_ADMIN_EMAILS);
  const rawClerkUserId = getAuth(req).userId;
  if (!allowedEmails.size || !rawClerkUserId) return false;
  const clerkUser = await clerkClient.users.getUser(rawClerkUserId);
  return hasVerifiedAllowedEmail(clerkUser.emailAddresses, allowedEmails);
}

export async function requirePlatformAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!await isPlatformAdmin(req)) {
      res.status(403).json({ error: m("auth.adminRestricted") });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireContentAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const isAllowed = await isContentAdmin(req);

    if (!isAllowed) {
      const allowedEmails = splitAllowlist(
        process.env.LEARNING_CONTENT_ADMIN_EMAILS,
      );
      const allowedUserIds = splitAllowlist(
        process.env.LEARNING_CONTENT_ADMIN_USER_IDS,
      );
      const isConfigured = allowedEmails.size > 0 || allowedUserIds.size > 0;
      res.status(403).json({
        error: isConfigured
          ? m("auth.creatorRestricted")
          : m("auth.creatorNotConfigured"),
      });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}

export async function isContentAdmin(req: Request): Promise<boolean> {
  if (!req.dbUser || req.dbUser.disabledAt) return false;
  if (await isPlatformAdmin(req)) return true;
  if (req.dbUser.role !== null) {
    return req.dbUser.role === "creator" || req.dbUser.role === "admin";
  }
  const auth = getAuth(req);
  const localUserId =
    typeof auth.sessionClaims?.userId === "string"
      ? auth.sessionClaims.userId.toLowerCase()
      : "";
  const rawClerkUserId = typeof auth.userId === "string" ? auth.userId : "";
  const clerkUserId = rawClerkUserId.toLowerCase();

  const allowedEmails = splitAllowlist(
    process.env.LEARNING_CONTENT_ADMIN_EMAILS,
  );
  const allowedUserIds = splitAllowlist(
    process.env.LEARNING_CONTENT_ADMIN_USER_IDS,
  );
  let isAllowed =
    (localUserId.length > 0 && allowedUserIds.has(localUserId)) ||
    (clerkUserId.length > 0 && allowedUserIds.has(clerkUserId));

  if (!isAllowed && allowedEmails.size > 0 && rawClerkUserId.length > 0) {
    const clerkUser = await clerkClient.users.getUser(rawClerkUserId);
    isAllowed = hasVerifiedAllowedEmail(
      clerkUser.emailAddresses,
      allowedEmails,
    );
  }

  return isAllowed;
}