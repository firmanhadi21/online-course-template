import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { GetDiscordCommunityResponse, ListDiscordMembersResponse, SyncDiscordMemberBody } from "@workspace/api-zod";
import { requireAuth, requirePlatformAdmin } from "../middlewares/clerkAuthMiddleware";
import { beginDiscordLink, CommunityError, consumeDiscordState, disconnectDiscordUser, finishDiscordLink,
  getDiscordCommunity, listDiscordMembers, syncDiscordUser } from "../lib/discord-community";
import { discordSetup } from "../lib/discord-api";
import { m } from "../lib/i18n";

const router: IRouter = Router();
const cookieName = "__Secure-discord-state";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/community/discord", maxAge: 10 * 60_000 };
const currentState = (req: Request) => req.headers.cookie?.split(";").map(c => c.trim()).find(c => c.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
// Same-origin-only custom header prevents cookie-authenticated cross-site mutations.
function action(req: Request, res: Response, next: NextFunction) {
  if (req.get("X-Discord-Action") !== "1" || req.get("Sec-Fetch-Site") === "cross-site") {
    res.status(403).json({ error: m("discord.sameOriginRequired") }); return;
  }
  next();
}
router.use("/community/discord", requireAuth, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/community/discord", async (req, res) => {
  res.json(GetDiscordCommunityResponse.parse(await getDiscordCommunity(req.dbUser!.id)));
});
router.post("/community/discord/connect", action, async (req, res) => {
  const flow = await beginDiscordLink(req.dbUser!.id);
  res.cookie(cookieName, flow.state, cookieOptions);
  res.json({ url: flow.url });
});
router.get("/community/discord/callback", async (req, res) => {
  res.set("Referrer-Policy", "no-referrer");
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const cookie = currentState(req);
  res.clearCookie(cookieName, cookieOptions);
  if (!cookie || cookie !== state || !await consumeDiscordState(req.dbUser!.id, state)) {
    res.redirect(303, "/community?discord=expired"); return;
  }
  if (req.query.error) { res.redirect(303, "/community?discord=cancelled"); return; }
  if (typeof req.query.code !== "string" || req.query.code.length > 4096 ||
      (req.query.iss !== undefined && req.query.iss !== "https://discord.com")) {
    res.redirect(303, "/community?discord=failed"); return;
  }
  try {
    await finishDiscordLink(req.dbUser!.id, req.query.code, state);
    res.redirect(303, "/community?discord=linked");
  } catch (error) {
    req.log.warn("Discord account linking failed");
    res.redirect(303, `/community?discord=${error instanceof CommunityError && error.statusCode === 409 ? "conflict" : "failed"}`);
  }
});
router.post("/community/discord/sync", action, async (req, res) => {
  await syncDiscordUser(req.dbUser!.id);
  res.json(GetDiscordCommunityResponse.parse(await getDiscordCommunity(req.dbUser!.id)));
});
router.delete("/community/discord", action, async (req, res) => {
  await disconnectDiscordUser(req.dbUser!.id);
  res.json(GetDiscordCommunityResponse.parse(await getDiscordCommunity(req.dbUser!.id)));
});
router.use("/admin/discord", requireAuth, requirePlatformAdmin, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/admin/discord", async (req, res) => {
  const page = Math.max(1, Math.min(100_000, Math.trunc(Number(req.query.page) || 1)));
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
  res.json(ListDiscordMembersResponse.parse({ ...await discordSetup(), ...await listDiscordMembers(search, page) }));
});
router.post("/admin/discord/sync", action, async (req, res) => {
  const parsed = SyncDiscordMemberBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.userId.trim()) { res.status(400).json({ error: m("discord.invalidMember") }); return; }
  const ok = await syncDiscordUser(parsed.data.userId);
  if (!ok) { res.status(502).json({ error: m("discord.syncFailedSaved") }); return; }
  res.json({ ok: true });
});
router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (error instanceof CommunityError) { res.status(error.statusCode).json({ error: error.message }); return; }
  next(error);
});
export default router;
