import {
  GetAdminUserResponse,
  ListAdminUsersQueryParams,
  ListAdminUsersResponse,
  UpdateAdminUserBody,
  UpdateAdminUserResponse,
} from "@workspace/api-zod";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  changeAdminUser,
  getAdminUser,
  listAdminUsers,
  AdminUserError,
} from "../lib/admin-users";
import { requireAuth, requirePlatformAdmin } from "../middlewares/clerkAuthMiddleware";
import { m } from "../lib/i18n";

const router: IRouter = Router();
router.use("/admin/users", requireAuth, requirePlatformAdmin);

router.get("/admin/users", async (req: Request, res: Response): Promise<void> => {
  const rawPage = req.query.page;
  const page = rawPage === undefined ? 1 :
    typeof rawPage === "string" && /^[1-9]\d*$/.test(rawPage) ? Number(rawPage) : NaN;
  const parsed = ListAdminUsersQueryParams.safeParse({ q: req.query.q, page });
  if (!parsed.success || !Number.isSafeInteger(page) || page > 10000) {
    res.status(400).json({ error: m("adminUsers.invalidQuery") });
    return;
  }
  res.json(ListAdminUsersResponse.parse(
    await listAdminUsers(parsed.data.q ?? "", page, req.dbUser!.id),
  ));
});

router.get("/admin/users/:userId", async (req: Request, res: Response): Promise<void> => {
  const userId = req.params.userId;
  if (typeof userId !== "string" || userId.length > 240) {
    res.status(400).json({ error: m("adminUsers.invalidAccount") });
    return;
  }
  const user = await getAdminUser(userId, req.dbUser!.id);
  if (!user) {
    res.status(404).json({ error: m("adminUsers.notFound") });
    return;
  }
  res.json(GetAdminUserResponse.parse(user));
});

router.patch("/admin/users/:userId", async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateAdminUserBody.safeParse(req.body);
  const userId = req.params.userId;
  if (
    !parsed.success ||
    (parsed.data.role === undefined && parsed.data.disabled === undefined) ||
    typeof userId !== "string" || userId.length > 240
  ) {
    res.status(400).json({ error: m("adminUsers.invalidChange") });
    return;
  }
  try {
    const user = await changeAdminUser(req.dbUser!.id, userId, parsed.data);
    req.log.info({ actorId: req.dbUser!.id, targetId: userId, role: parsed.data.role, disabled: parsed.data.disabled },
      "Administrator changed account access");
    res.json(UpdateAdminUserResponse.parse(user));
  } catch (error) {
    if (error instanceof AdminUserError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    throw error;
  }
});

export default router;