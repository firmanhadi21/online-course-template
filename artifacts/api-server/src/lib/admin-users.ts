import {
  adminUserChangesTable,
  db,
  lifetimeEntitlementsTable,
  usersTable,
  type User,
} from "@workspace/db";
import { desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  getCurrentBootstrapAdminIds,
  isLegacyCreatorAccount,
} from "../middlewares/clerkAuthMiddleware";
import { m } from "./i18n";

export class AdminUserError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

type AdminRole = "learner" | "creator" | "admin";
type UserWithPass = {
  user: User;
  passStatus: string | null;
  passProvider: string | null;
};

function adminUserView(row: UserWithPass, actorId: string, bootstrapIds: Set<string>) {
  const user = row.user;
  const bootstrap = bootstrapIds.has(user.id);
  const legacy = user.role === null && isLegacyCreatorAccount(user);
  const role = bootstrap ? "admin" : (user.role ?? (legacy ? "creator" : "learner"));
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: role as AdminRole,
    roleSource: bootstrap ? "bootstrap" as const : user.role !== null ? "assigned" as const : "inherited" as const,
    disabledAt: user.disabledAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    hasLearningPass: row.passStatus === "active",
    learningPassProvider: row.passStatus === "active" ? row.passProvider : null,
    canManage: user.id !== actorId && !bootstrap,
  };
}

const passSelection = {
  user: usersTable,
  passStatus: lifetimeEntitlementsTable.status,
  passProvider: lifetimeEntitlementsTable.provider,
};

export async function listAdminUsers(search: string, page: number, actorId: string) {
  const bootstrapIds = await getCurrentBootstrapAdminIds();
  const safeSearch = search.trim();
  const pattern = `%${safeSearch.replace(/[\\%_]/g, "\\$&")}%`;
  const filter = safeSearch
    ? or(
        ilike(usersTable.email, pattern),
        ilike(usersTable.firstName, pattern),
        ilike(usersTable.lastName, pattern),
        ilike(usersTable.id, pattern),
      )
    : undefined;
  const [items, [{ total }]] = await Promise.all([
    db.select(passSelection)
      .from(usersTable)
      .leftJoin(lifetimeEntitlementsTable, eq(lifetimeEntitlementsTable.userId, usersTable.id))
      .where(filter)
      .orderBy(desc(usersTable.createdAt), desc(usersTable.id))
      .limit(25)
      .offset((page - 1) * 25),
    db.select({ total: sql<number>`count(*)::int` }).from(usersTable).where(filter),
  ]);
  return { items: items.map((row) => adminUserView(row, actorId, bootstrapIds)), total, page, pageSize: 25 };
}

export async function getAdminUser(userId: string, actorId: string) {
  const bootstrapIds = await getCurrentBootstrapAdminIds();
  const [row] = await db.select(passSelection)
    .from(usersTable)
    .leftJoin(lifetimeEntitlementsTable, eq(lifetimeEntitlementsTable.userId, usersTable.id))
    .where(eq(usersTable.id, userId))
    .limit(1);
  return row ? adminUserView(row, actorId, bootstrapIds) : undefined;
}

export async function changeAdminUser(
  actorId: string,
  targetId: string,
  change: { role?: AdminRole; disabled?: boolean },
) {
  if (actorId === targetId) throw new AdminUserError(409, m("adminUsers.cannotChangeSelf"));
  await db.transaction(async (tx) => {
    // Serialize role changes so two admins cannot each demote the other last admin.
    await tx.execute(sql`select pg_advisory_xact_lock(205051045)`);
    const bootstrapIds = await getCurrentBootstrapAdminIds();
    const [actor] = await tx.select().from(usersTable)
      .where(eq(usersTable.id, actorId)).for("update");
    if (!actor || actor.disabledAt || (actor.role !== "admin" && !bootstrapIds.has(actorId))) {
      throw new AdminUserError(403, m("adminUsers.accessChanged"));
    }
    const [target] = await tx.select().from(usersTable)
      .where(eq(usersTable.id, targetId)).for("update");
    if (!target) throw new AdminUserError(404, m("adminUsers.notFound"));
    if (bootstrapIds.has(target.id)) {
      throw new AdminUserError(409, m("adminUsers.bootstrapLocked"));
    }
    const nextRole = change.role ?? target.role;
    const nextDisabledAt = change.disabled === undefined
      ? target.disabledAt
      : change.disabled ? (target.disabledAt ?? new Date()) : null;
    if (nextRole === target.role && nextDisabledAt?.getTime() === target.disabledAt?.getTime()) {
      throw new AdminUserError(400, m("adminUsers.noChanges"));
    }
    if (target.role === "admin" && !target.disabledAt && (nextRole !== "admin" || nextDisabledAt)) {
      const possibleAdmins = await tx.select({
        id: usersTable.id, role: usersTable.role, disabledAt: usersTable.disabledAt,
      }).from(usersTable).where(
        or(eq(usersTable.role, "admin"),
          bootstrapIds.size ? inArray(usersTable.id, [...bootstrapIds]) : undefined),
      );
      const remaining = possibleAdmins.filter((user) =>
        user.id !== targetId && !user.disabledAt &&
        (user.role === "admin" || bootstrapIds.has(user.id)));
      if (remaining.length === 0) {
        throw new AdminUserError(409, m("adminUsers.lastAdmin"));
      }
    }
    await tx.update(usersTable)
      .set({ role: nextRole, disabledAt: nextDisabledAt })
      .where(eq(usersTable.id, targetId));
    await tx.insert(adminUserChangesTable).values({
      actorUserId: actorId,
      targetUserId: targetId,
      previousRole: target.role,
      nextRole,
      previousDisabledAt: target.disabledAt,
      nextDisabledAt,
    });
  });
  return getAdminUser(targetId, actorId);
}