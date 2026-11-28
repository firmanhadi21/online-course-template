import {
  GetLearningPassPaymentParams,
  GetLearningPassPaymentResponse,
  GetLearningPassStatusResponse,
  QuoteLearningPassBody,
  QuoteLearningPassResponse,
  GetWorkshopPaymentParams,
  GetWorkshopPaymentResponse,
  StartLearningPassCheckoutBody,
  StartWorkshopCheckoutParams,
  StartWorkshopCheckoutResponse,
  StartLearningPassCheckoutResponse,
} from "@workspace/api-zod";
import {
  db,
  learningPassPaymentsTable,
  workshopsTable,
} from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";

import { hasActiveLifetimePass } from "../lib/course-access";
import {
  applyVerifiedMidtransStatus,
  markCreatingOrderNotCreated,
  markLearningPassCheckoutCreated,
  reconcileLearningPassCheckoutFailure,
  reserveLearningPassCheckout,
} from "../lib/learning-pass-payments";
import {
  createMidtransCheckout,
  getMidtransPaymentStatus,
  isExpectedPaymentAmount,
  isMidtransConfigured,
  quoteLearningPass,
  parseMidtransNotification,
  verifiesMidtransNotification,
} from "../lib/midtrans";
import { requireAuth } from "../middlewares/clerkAuthMiddleware";
import { formatValidationError } from "../lib/api-errors";
import {
  applyVerifiedWorkshopMidtransStatus,
  getWorkshopPaymentForUser,
  markCreatingWorkshopOrderNotCreated,
  markWorkshopCheckoutCreated,
  isPaidWorkshop,
  reconcileWorkshopCheckoutFailure,
  reserveWorkshopCheckout,
} from "../lib/workshop-payments";
import { normalizeLiveEventType } from "../lib/live-events";
import { m } from "../lib/i18n";

const router: IRouter = Router();

router.post(
  "/payments/learning-pass/quote",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const body = QuoteLearningPassBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({
        error: formatValidationError(body.error, m("subject.promoCode")),
      });
      return;
    }
    if (await hasActiveLifetimePass(req.dbUser!.id)) {
      res.status(409).json({ error: m("payment.passAlreadyActive") });
      return;
    }
    const quote = quoteLearningPass(body.data.promoCode);
    if (!quote) {
      res.status(400).json({ error: m("payment.invalidPromo") });
      return;
    }
    res.json(QuoteLearningPassResponse.parse(quote));
  },
);

function publicAppUrl(): URL | undefined {
  const configured = process.env.LEARNING_PASS_PUBLIC_URL;
  if (!configured) return undefined;
  try {
    const base = new URL(configured);
    if (base.protocol !== "https:" && base.protocol !== "http:") return undefined;
    if (process.env.MIDTRANS_IS_PRODUCTION === "true" && base.protocol !== "https:") {
      return undefined;
    }
    return base;
  } catch {
    return undefined;
  }
}

function finishUrlFor(base: URL, orderId: string): string {
  const finish = new URL("/checkout/result", base);
  finish.searchParams.set("order_id", orderId);
  return finish.toString();
}

function notificationUrlFor(base: URL): string {
  return new URL("/api/payments/midtrans/notifications", base).toString();
}

router.post(
  "/payments/learning-pass/checkout",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    if (!isMidtransConfigured()) {
      res.status(503).json({ error: m("payment.notConfigured") });
      return;
    }
    const body = StartLearningPassCheckoutBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({
        error: formatValidationError(body.error, m("subject.promoCode")),
      });
      return;
    }
    const quote = quoteLearningPass(body.data.promoCode);
    if (!quote) {
      res.status(400).json({ error: m("payment.invalidPromo") });
      return;
    }
    const appUrl = publicAppUrl();
    if (!appUrl) {
      req.log.error("LEARNING_PASS_PUBLIC_URL is unavailable");
      res.status(503).json({
        error: m("payment.unavailable"),
      });
      return;
    }
    const notificationUrl = notificationUrlFor(appUrl);

    const checkout = await reserveLearningPassCheckout(req.dbUser!.id, quote);

    if (checkout.kind === "active") {
      res.status(409).json({ error: m("payment.passAlreadyActive") });
      return;
    }
    if (checkout.kind === "pending") {
      res.status(409).json({
        error: m("payment.learningPassPending"),
      });
      return;
    }

    try {
      const midtransCheckout = await createMidtransCheckout({
        orderId: checkout.orderId,
        amount: checkout.amount,
        item: { id: "learning-pass", name: "Learning Pass" },
        finishUrl: finishUrlFor(appUrl, checkout.orderId),
        notificationUrl,
      });
      await markLearningPassCheckoutCreated(checkout.orderId);
      res.status(201).json(
        StartLearningPassCheckoutResponse.parse({
          orderId: checkout.orderId,
          redirectUrl: midtransCheckout.redirectUrl,
          amount: checkout.amount,
          discountAmount: checkout.discountAmount,
        }),
      );
    } catch (error) {
      try {
        const outcome = await reconcileLearningPassCheckoutFailure(
          checkout.orderId,
          getMidtransPaymentStatus,
        );
        if (outcome === "unknown") throw new Error("Reconciliation unavailable");
      } catch (reconciliationError) {
        req.log.warn(
          { err: reconciliationError, orderId: checkout.orderId },
          "Midtrans checkout outcome remains unknown",
        );
      }
      req.log.error(
        { err: error, orderId: checkout.orderId },
        "Midtrans checkout creation failed",
      );
      res.status(503).json({
        error: m("payment.unavailable"),
      });
    }
  },
);

router.get(
  "/payments/learning-pass/status",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    res.json(
      GetLearningPassStatusResponse.parse({
        hasAccess: await hasActiveLifetimePass(req.dbUser!.id),
      }),
    );
  },
);

router.get(
  "/payments/learning-pass/:orderId",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const params = GetLearningPassPaymentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.paymentParams")),
      });
      return;
    }

    let [payment] = await db
      .select()
      .from(learningPassPaymentsTable)
      .where(
        and(
          eq(learningPassPaymentsTable.orderId, params.data.orderId),
          eq(learningPassPaymentsTable.userId, req.dbUser!.id),
        ),
      )
      .limit(1);

    if (!payment) {
      res.status(404).json({ error: m("payment.notFound") });
      return;
    }

    if (payment.status === "creating" || payment.status === "pending") {
      try {
        const providerStatus = await getMidtransPaymentStatus(payment.orderId);
        if (providerStatus) {
          await applyVerifiedMidtransStatus(payment.orderId, providerStatus);
        } else if (payment.status === "creating") {
          await markCreatingOrderNotCreated(payment.orderId);
        }
        [payment] = await db
          .select()
          .from(learningPassPaymentsTable)
          .where(eq(learningPassPaymentsTable.id, payment.id))
          .limit(1);
      } catch (error) {
        req.log.warn(
          { err: error, orderId: payment.orderId },
          "Midtrans payment status is not yet available",
        );
      }
    }

    if (!payment) {
      res.status(404).json({ error: m("payment.notFound") });
      return;
    }

    res.json(
      GetLearningPassPaymentResponse.parse({
        orderId: payment.orderId,
        status: payment.status === "creating" ? "pending" : payment.status,
        hasAccess: await hasActiveLifetimePass(req.dbUser!.id),
      }),
    );
  },
);

router.post(
  "/payments/workshops/:slug/checkout",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    if (!isMidtransConfigured()) {
      res.status(503).json({ error: m("payment.notConfigured") });
      return;
    }
    const params = StartWorkshopCheckoutParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.workshopParams")),
      });
      return;
    }
    const appUrl = publicAppUrl();
    if (!appUrl) {
      req.log.error("LEARNING_PASS_PUBLIC_URL is unavailable");
      res.status(503).json({ error: m("payment.unavailable") });
      return;
    }

    const [workshop] = await db
      .select()
      .from(workshopsTable)
      .where(
        and(
          eq(workshopsTable.slug, params.data.slug),
          eq(workshopsTable.status, "published"),
        ),
      )
      .limit(1);
    if (!workshop) {
      res.status(404).json({ error: m("workshop.notFound") });
      return;
    }
    if (normalizeLiveEventType(workshop.eventType) !== "workshop") {
      res.status(400).json({
        error: m("payment.webinarNotPayable"),
      });
      return;
    }
    if (workshop.availability !== "available") {
      res.status(400).json({
        error: m("payment.workshopNotForSale"),
      });
      return;
    }
    if (!isPaidWorkshop(workshop)) {
      res.status(400).json({
        error: m("payment.workshopFree"),
      });
      return;
    }

    const checkout = await reserveWorkshopCheckout({
      userId: req.dbUser!.id,
      workshop,
      hasLearningPass: await hasActiveLifetimePass(req.dbUser!.id),
    });
    if (checkout.kind === "purchased") {
      res.status(409).json({ error: m("payment.workshopOwned") });
      return;
    }
    if (checkout.kind === "pending") {
      res.status(409).json({
        error: m("payment.workshopPending"),
      });
      return;
    }

    try {
      const midtransCheckout = await createMidtransCheckout({
        orderId: checkout.orderId,
        amount: checkout.price.amount,
        item: {
          id: `workshop-${workshop.slug}`.slice(0, 50),
          name: workshop.title.slice(0, 50),
        },
        finishUrl: finishUrlFor(appUrl, checkout.orderId),
        notificationUrl: notificationUrlFor(appUrl),
      });
      await markWorkshopCheckoutCreated(checkout.orderId);
      res.status(201).json(
        StartWorkshopCheckoutResponse.parse({
          orderId: checkout.orderId,
          redirectUrl: midtransCheckout.redirectUrl,
        }),
      );
    } catch (error) {
      try {
        const outcome = await reconcileWorkshopCheckoutFailure(
          checkout.orderId,
          getMidtransPaymentStatus,
        );
        if (outcome === "unknown") throw new Error("Reconciliation unavailable");
      } catch (reconciliationError) {
        req.log.warn(
          { err: reconciliationError, orderId: checkout.orderId },
          "Midtrans workshop checkout outcome remains unknown",
        );
      }
      req.log.error(
        { err: error, orderId: checkout.orderId },
        "Midtrans workshop checkout creation failed",
      );
      res.status(503).json({ error: m("payment.unavailable") });
    }
  },
);

router.get(
  "/payments/workshops/:orderId",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const params = GetWorkshopPaymentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.paymentParams")),
      });
      return;
    }
    let payment = await getWorkshopPaymentForUser(
      params.data.orderId,
      req.dbUser!.id,
    );
    if (!payment) {
      res.status(404).json({ error: m("payment.notFound") });
      return;
    }
    if (payment.status === "creating" || payment.status === "pending") {
      try {
        const providerStatus = await getMidtransPaymentStatus(payment.orderId);
        if (providerStatus) {
          await applyVerifiedWorkshopMidtransStatus(payment.orderId, providerStatus);
        } else if (payment.status === "creating") {
          await markCreatingWorkshopOrderNotCreated(payment.orderId);
        }
        payment = await getWorkshopPaymentForUser(
          params.data.orderId,
          req.dbUser!.id,
        );
      } catch (error) {
        req.log.warn(
          { err: error, orderId: payment.orderId },
          "Midtrans workshop payment status is not yet available",
        );
      }
    }
    if (!payment) {
      res.status(404).json({ error: m("payment.notFound") });
      return;
    }
    res.json(
      GetWorkshopPaymentResponse.parse({
        ...payment,
        status: payment.status === "creating" ? "pending" : payment.status,
      }),
    );
  },
);

router.post(
  "/payments/midtrans/notifications",
  async (req: Request, res: Response): Promise<void> => {
    const notification = parseMidtransNotification(req.body);
    if (!notification) {
      req.log.warn("Rejected malformed Midtrans notification");
      res.status(400).json({ error: m("payment.invalidNotification") });
      return;
    }

    try {
      if (!verifiesMidtransNotification(notification)) {
        req.log.warn({ orderId: notification.order_id }, "Rejected Midtrans signature");
        res.status(400).json({ error: m("payment.invalidNotification") });
        return;
      }
    } catch (error) {
      req.log.error({ err: error }, "Unable to verify Midtrans signature");
      res.status(500).json({
        error: m("payment.verificationUnavailable"),
      });
      return;
    }

    let providerStatus;
    try {
      providerStatus = await getMidtransPaymentStatus(notification.order_id);
    } catch (error) {
      req.log.error(
        { err: error, orderId: notification.order_id },
        "Unable to verify Midtrans payment status",
      );
      res.status(500).json({
        error: m("payment.verificationUnavailable"),
      });
      return;
    }

    if (
      !providerStatus ||
      providerStatus.order_id !== notification.order_id ||
      String(Number(providerStatus.gross_amount)) !==
        String(Number(notification.gross_amount)) ||
      !providerStatus.transaction_status ||
      providerStatus.transaction_status !== notification.transaction_status
    ) {
      req.log.warn(
        { orderId: notification.order_id },
        "Rejected mismatched Midtrans payment status",
      );
      res.status(400).json({ error: m("payment.invalidNotification") });
      return;
    }

    if (notification.order_id.startsWith("LP-")) {
      const [payment] = await db
        .select({ amount: learningPassPaymentsTable.amount })
        .from(learningPassPaymentsTable)
        .where(eq(learningPassPaymentsTable.orderId, notification.order_id))
        .limit(1);
      if (
        payment &&
        !isExpectedPaymentAmount(providerStatus.gross_amount ?? "", payment.amount)
      ) {
        req.log.warn(
          { orderId: notification.order_id },
          "Rejected Midtrans amount that does not match the stored order",
        );
        res.status(400).json({ error: m("payment.invalidNotification") });
        return;
      }
    }

    const processed = notification.order_id.startsWith("LP-")
      ? await applyVerifiedMidtransStatus(notification.order_id, providerStatus)
      : notification.order_id.startsWith("WS-")
        ? await applyVerifiedWorkshopMidtransStatus(
            notification.order_id,
            providerStatus,
          )
        : false;

    if (!processed) {
      req.log.warn({ orderId: notification.order_id }, "Midtrans order was not found");
      res.status(404).json({ error: m("payment.notFound") });
      return;
    }

    // Midtrans expects a successful notification acknowledgement as HTTP 200.
    res.sendStatus(200);
  },
);

export default router;