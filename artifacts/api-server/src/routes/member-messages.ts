import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { SendMemberMessageBody, SendMemberMessageResponse, ListMemberMessagesResponse, SendMemberMessageTestBody, SendMemberMessageTestResponse } from "@workspace/api-zod";
import { requireAuth, requirePlatformAdmin } from "../middlewares/clerkAuthMiddleware";
import { queueMemberMessage, listMemberMessages, MemberMessageError, memberMessageSendingEnabled, sendMemberMessageTest } from "../lib/member-messages";
import { m } from "../lib/i18n";

const router: IRouter = Router();
router.use("/admin/member-messages", requireAuth, requirePlatformAdmin);
router.post("/admin/member-messages/test", async (req, res): Promise<void> => {
  const parsed = SendMemberMessageTestBody.strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: m("messages.invalidSubjectOrBody") }); return;
  }
  try {
    const receipt = await sendMemberMessageTest(req.dbUser!.id, getAuth(req).userId!, parsed.data);
    req.log.info({ actorId: req.dbUser!.id }, "Member message test accepted; no campaign queued");
    res.json(SendMemberMessageTestResponse.parse(receipt));
  } catch (error) {
    if (error instanceof MemberMessageError) { res.status(error.statusCode).json({ error: error.message }); return; }
    throw error;
  }
});
router.get("/admin/member-messages", async (_req, res) => {
  res.json(ListMemberMessagesResponse.parse(await listMemberMessages()));
});
router.post("/admin/member-messages", async (req, res): Promise<void> => {
  const parsed = SendMemberMessageBody.safeParse(req.body);
  if (!parsed.success || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.data.requestId)) {
    res.status(400).json({ error: m("messages.invalidRequest") }); return;
  }
  if (!memberMessageSendingEnabled()) {
    res.status(503).json({ error: m("messages.sendingUnavailable") }); return;
  }
  try {
    const receipt = await queueMemberMessage(req.dbUser!.id, parsed.data);
    req.log.info({ actorId: req.dbUser!.id, messageId: receipt.id, recipients: receipt.recipients }, "Member message queued");
    res.status(202).json(SendMemberMessageResponse.parse(receipt));
  } catch (error) {
    if (error instanceof MemberMessageError) { res.status(error.statusCode).json({ error: error.message }); return; }
    throw error;
  }
});
export default router;
