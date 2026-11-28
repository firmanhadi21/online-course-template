import {
  CancelWebinarReservationResponse,
  CreateCreatorWorkshopBody,
  CreateCreatorWorkshopResponse,
  DeleteCreatorWorkshopParams,
  GetCreatorWorkshopParams,
  GetCreatorWorkshopResponse,
  GetWorkshopParams,
  GetWorkshopResponse,
  ListWorkshopsQueryParams,
  ListCreatorWorkshopsResponse,
  ListWorkshopsResponse,
  ReserveWebinarResponse,
  UpdateCreatorWorkshopBody,
  UpdateCreatorWorkshopParams,
  UpdateCreatorWorkshopResponse,
  type WorkshopInput,
} from "@workspace/api-zod";
import {
  db,
  webinarReservationsTable,
  workshopPaymentsTable,
  workshopsTable,
  type Workshop,
} from "@workspace/db";
import { getAuth } from "@clerk/express";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";

import { formatValidationError } from "../lib/api-errors";
import { hasActiveLifetimePass } from "../lib/course-access";
import {
  hasLiveEventAccess,
  normalizeLiveEventAccess,
  normalizeLiveEventType,
  type LiveEventAccessType,
} from "../lib/live-events";
import {
  lockAllWebinarReminderReservations,
  lockWebinarReminderReservation,
} from "../lib/webinar-reminders";
import {
  calculateWorkshopPrice,
  normalizeWorkshopPricingType,
} from "../lib/workshop-payments";
import {
  requireAuth,
  requireContentAdmin,
  resolveAuthenticatedUser,
} from "../middlewares/clerkAuthMiddleware";
import { m } from "../lib/i18n";

const router: IRouter = Router();

function nullableText(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function toInputValues(input: WorkshopInput) {
  return {
    slug: input.slug.trim().toLowerCase(),
    title: input.title.trim(),
    shortDescription: input.shortDescription.trim(),
    description: input.description.trim(),
    format: input.format.trim(),
    eventType: input.eventType,
    accessType: input.accessType,
    pricingType: input.eventType === "webinar" ? input.accessType : input.pricingType,
    price: input.eventType === "webinar" ? 0 : input.price,
    availability: input.availability,
    capacity: input.capacity,
    scheduledAt: input.scheduledAt,
    hostName: nullableText(input.hostName),
    meetingUrl: nullableText(input.meetingUrl),
    meetingDetails: nullableText(input.meetingDetails),
    status: input.status,
    updatedAt: new Date(),
  };
}

function validateWorkshopInput(input: ReturnType<typeof toInputValues>): string | undefined {
  if (
    !input.slug ||
    !input.title ||
    !input.shortDescription ||
    !input.description ||
    !input.format
  ) {
    return m("workshop.incomplete");
  }
  if (input.eventType === "workshop") {
    if (
      (input.accessType !== "free" && input.accessType !== "paid") ||
      input.accessType !== input.pricingType
    ) {
      return m("workshop.accessMismatch");
    }
    if (input.pricingType === "free" && input.price !== 0) {
      return m("workshop.freeNeedsZeroPrice");
    }
    if (input.pricingType === "paid" && input.price <= 0) {
      return m("workshop.paidNeedsPrice");
    }
    return undefined;
  }
  if (input.pricingType !== "free" && input.pricingType !== "member_only") {
    return m("webinar.accessOptions");
  }
  if (input.accessType !== "free" && input.accessType !== "member_only") {
    return m("webinar.accessOptions");
  }
  if (input.price !== 0) {
    return m("webinar.noSeparatePayment");
  }
  if (input.meetingUrl) {
    try {
      const url = new URL(input.meetingUrl);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        return m("webinar.linkProtocol");
      }
    } catch {
      return m("webinar.invalidLink");
    }
  }
  if (
    input.status === "published" &&
    (!input.scheduledAt || !input.hostName || !input.meetingUrl)
  ) {
    return m("webinar.publishRequirements");
  }
  return undefined;
}

function toWorkshopSummary(
  workshop: Workshop,
  hasLearningPass: boolean,
  isPurchased: boolean,
) {
  const eventType = normalizeLiveEventType(workshop.eventType);
  const accessType = normalizeLiveEventAccess(workshop);
  const hasAccess = hasLiveEventAccess({
    eventType,
    accessType,
    hasLearningPass,
  });
  const price = calculateWorkshopPrice({
    standardAmount: eventType === "workshop" ? workshop.price : 0,
    pricingType: eventType === "workshop" ? workshop.pricingType : "free",
    hasLearningPass,
  });
  return {
    slug: workshop.slug,
    title: workshop.title,
    shortDescription: workshop.shortDescription,
    format: workshop.format,
    eventType,
    pricingType: eventType === "workshop"
      ? normalizeWorkshopPricingType(workshop.pricingType)
      : "free" as const,
    accessType,
    standardPrice: price.standardAmount,
    discountedPrice: price.amount,
    discountPercent: price.discountAmount > 0 ? 30 : 0,
    hasLearningPassDiscount: price.discountAmount > 0,
    availability: workshop.availability as "available" | "upcoming" | "closed",
    capacity: workshop.capacity,
    scheduledAt: workshop.scheduledAt,
    hostName: workshop.hostName,
    meetingUrl: hasAccess ? workshop.meetingUrl : null,
    meetingDetails: hasAccess ? workshop.meetingDetails : null,
    hasAccess,
    isLocked: !hasAccess,
    isPurchased,
  };
}

function toWorkshopDetail(
  workshop: Workshop,
  hasLearningPass: boolean,
  isPurchased: boolean,
  includeProtectedDetails = false,
  isReserved = false,
) {
  const summary = toWorkshopSummary(workshop, hasLearningPass, isPurchased);
  return {
    ...summary,
    description: workshop.description,
    meetingUrl: includeProtectedDetails ? workshop.meetingUrl : summary.meetingUrl,
    meetingDetails: includeProtectedDetails
      ? workshop.meetingDetails
      : summary.meetingDetails,
    isReserved,
  };
}

function toCreatorWorkshop(workshop: Workshop, attendeeCount = 0) {
  return {
    ...toWorkshopDetail(workshop, false, false, true),
    status: workshop.status as "draft" | "published",
    createdAt: workshop.createdAt.toISOString(),
    updatedAt: workshop.updatedAt.toISOString(),
    attendeeCount,
  };
}

async function personalizedContext(req: Request, workshops: Workshop[]) {
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    return {
      hasLearningPass: false,
      purchasedIds: new Set<string>(),
      reservedIds: new Set<string>(),
    };
  }

  const [hasLearningPass, payments, reservations] = await Promise.all([
    hasActiveLifetimePass(user.id),
    workshops.length === 0
      ? Promise.resolve([])
      : db
          .select({ workshopId: workshopPaymentsTable.workshopId })
          .from(workshopPaymentsTable)
          .where(
            and(
              eq(workshopPaymentsTable.userId, user.id),
              eq(workshopPaymentsTable.status, "paid"),
              inArray(
                workshopPaymentsTable.workshopId,
                workshops.map((workshop) => workshop.id),
              ),
            ),
          ),
    workshops.length === 0
      ? Promise.resolve([])
      : db
          .select({ webinarId: webinarReservationsTable.webinarId })
          .from(webinarReservationsTable)
          .where(
            and(
              eq(webinarReservationsTable.userId, user.id),
              inArray(
                webinarReservationsTable.webinarId,
                workshops.map((workshop) => workshop.id),
              ),
            ),
          ),
  ]);
  return {
    hasLearningPass,
    purchasedIds: new Set(payments.map((payment) => payment.workshopId)),
    reservedIds: new Set(reservations.map((reservation) => reservation.webinarId)),
  };
}

async function attendeeCounts(workshops: Workshop[]): Promise<Map<string, number>> {
  if (workshops.length === 0) return new Map();
  const rows = await db
    .select({
      webinarId: webinarReservationsTable.webinarId,
      attendeeCount: count(),
    })
    .from(webinarReservationsTable)
    .where(inArray(webinarReservationsTable.webinarId, workshops.map((workshop) => workshop.id)))
    .groupBy(webinarReservationsTable.webinarId);
  return new Map(rows.map((row) => [row.webinarId, Number(row.attendeeCount)]));
}

router.get("/workshops", async (req: Request, res: Response): Promise<void> => {
  const query = ListWorkshopsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: formatValidationError(query.error, m("subject.eventFilters")) });
    return;
  }
  const eventType = query.data.eventType ?? "workshop";
  const workshops = await db
    .select()
    .from(workshopsTable)
    .where(
      and(
        eq(workshopsTable.status, "published"),
        eq(workshopsTable.eventType, eventType),
      ),
    )
    .orderBy(desc(workshopsTable.createdAt));
  const context = await personalizedContext(req, workshops);
  res.set("Cache-Control", "private, max-age=30");
  res.json(
    ListWorkshopsResponse.parse(
      workshops.map((workshop) =>
        toWorkshopSummary(
          workshop,
          context.hasLearningPass,
          context.purchasedIds.has(workshop.id),
        ),
      ),
    ),
  );
});

router.get("/workshops/:slug", async (req: Request, res: Response): Promise<void> => {
  const params = GetWorkshopParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: formatValidationError(params.error, m("subject.workshopParams")) });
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
  const context = await personalizedContext(req, [workshop]);
  res.set("Cache-Control", "private, no-store");
  res.json(
    GetWorkshopResponse.parse(
      toWorkshopDetail(
        workshop,
        context.hasLearningPass,
        context.purchasedIds.has(workshop.id),
        false,
        context.reservedIds.has(workshop.id),
      ),
    ),
  );
});

router.post(
  "/workshops/:slug/reservation",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const params = GetWorkshopParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: formatValidationError(params.error, m("subject.webinarParams")) });
      return;
    }
    const [webinar] = await db
      .select()
      .from(workshopsTable)
      .where(
        and(
          eq(workshopsTable.slug, params.data.slug),
          eq(workshopsTable.eventType, "webinar"),
          eq(workshopsTable.status, "published"),
        ),
      )
      .limit(1);
    if (!webinar) {
      res.status(404).json({ error: m("webinar.notFound") });
      return;
    }
    if (webinar.availability === "closed") {
      res.status(409).json({ error: m("webinar.closed") });
      return;
    }

    const user = req.dbUser ?? (await resolveAuthenticatedUser(req));
    if (!user) {
      res.status(401).json({ error: m("auth.signInRequired") });
      return;
    }
    const hasAccess = hasLiveEventAccess({
      eventType: webinar.eventType,
      accessType: normalizeLiveEventAccess(webinar),
      hasLearningPass: await hasActiveLifetimePass(user.id),
    });
    if (!hasAccess) {
      res.status(403).json({ error: m("webinar.membersOnly") });
      return;
    }

    const auth = getAuth(req);
    const clerkUserId = typeof auth.userId === "string" ? auth.userId : null;
    const [created] = await db
      .insert(webinarReservationsTable)
      .values({
        id: crypto.randomUUID(),
        webinarId: webinar.id,
        userId: user.id,
        clerkUserId,
      })
      .onConflictDoNothing({
        target: [webinarReservationsTable.webinarId, webinarReservationsTable.userId],
      })
      .returning();
    const reservation =
      created ??
      (
        await db
          .select()
          .from(webinarReservationsTable)
          .where(
            and(
              eq(webinarReservationsTable.webinarId, webinar.id),
              eq(webinarReservationsTable.userId, user.id),
            ),
          )
          .limit(1)
      )[0];
    if (!reservation) {
      res.status(500).json({ error: m("webinar.reservationFailed") });
      return;
    }
    res.json(
      ReserveWebinarResponse.parse({
        isReserved: true,
        reservedAt: reservation.reservedAt,
      }),
    );
  },
);

router.delete(
  "/workshops/:slug/reservation",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const params = GetWorkshopParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: formatValidationError(params.error, m("subject.webinarParams")) });
      return;
    }
    const [webinar] = await db
      .select({ id: workshopsTable.id })
      .from(workshopsTable)
      .where(
        and(
          eq(workshopsTable.slug, params.data.slug),
          eq(workshopsTable.eventType, "webinar"),
          eq(workshopsTable.status, "published"),
        ),
      )
      .limit(1);
    if (!webinar) {
      res.status(404).json({ error: m("webinar.notFound") });
      return;
    }
    const user = req.dbUser ?? (await resolveAuthenticatedUser(req));
    if (!user) {
      res.status(401).json({ error: m("auth.signInRequired") });
      return;
    }
    await db.transaction(async (tx) => {
      await lockWebinarReminderReservation(tx, webinar.id, user.id);
      await tx
        .delete(webinarReservationsTable)
        .where(
          and(
            eq(webinarReservationsTable.webinarId, webinar.id),
            eq(webinarReservationsTable.userId, user.id),
          ),
        );
    });
    res.json(CancelWebinarReservationResponse.parse({ isReserved: false, reservedAt: null }));
  },
);

router.use("/creator/workshops", requireAuth, requireContentAdmin);

router.get("/creator/workshops", async (_req: Request, res: Response): Promise<void> => {
  const workshops = await db.select().from(workshopsTable).orderBy(desc(workshopsTable.updatedAt));
  const counts = await attendeeCounts(workshops);
  res.json(
    ListCreatorWorkshopsResponse.parse(
      workshops.map((workshop) => toCreatorWorkshop(workshop, counts.get(workshop.id) ?? 0)),
    ),
  );
});

router.post("/creator/workshops", async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateCreatorWorkshopBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatValidationError(parsed.error, m("subject.workshopData")) });
    return;
  }
  const values = toInputValues(parsed.data);
  const issue = validateWorkshopInput(values);
  if (issue) {
    res.status(400).json({ error: issue });
    return;
  }
  const [existing] = await db
    .select({ id: workshopsTable.id })
    .from(workshopsTable)
    .where(eq(workshopsTable.slug, values.slug))
    .limit(1);
  if (existing) {
    res.status(409).json({ error: m("workshop.slugTaken") });
    return;
  }
  const { accessType: _accessType, ...storedValues } = values;
  const [workshop] = await db
    .insert(workshopsTable)
    .values({ id: crypto.randomUUID(), ...storedValues })
    .returning();
  res.status(201).json(CreateCreatorWorkshopResponse.parse(toCreatorWorkshop(workshop)));
});

router.get("/creator/workshops/:slug", async (req: Request, res: Response): Promise<void> => {
  const params = GetCreatorWorkshopParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: formatValidationError(params.error, m("subject.workshopParams")) });
    return;
  }
  const [workshop] = await db.select().from(workshopsTable).where(eq(workshopsTable.slug, params.data.slug)).limit(1);
  if (!workshop) {
    res.status(404).json({ error: m("workshop.notFound") });
    return;
  }
  const counts = await attendeeCounts([workshop]);
  res.json(
    GetCreatorWorkshopResponse.parse(toCreatorWorkshop(workshop, counts.get(workshop.id) ?? 0)),
  );
});

router.put("/creator/workshops/:slug", async (req: Request, res: Response): Promise<void> => {
  const params = UpdateCreatorWorkshopParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: formatValidationError(params.error, m("subject.workshopParams")) });
    return;
  }
  const parsed = UpdateCreatorWorkshopBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatValidationError(parsed.error, m("subject.workshopData")) });
    return;
  }
  const values = toInputValues(parsed.data);
  const issue = validateWorkshopInput(values);
  if (issue) {
    res.status(400).json({ error: issue });
    return;
  }
  const [existing] = await db.select().from(workshopsTable).where(eq(workshopsTable.slug, params.data.slug)).limit(1);
  if (!existing) {
    res.status(404).json({ error: m("workshop.notFound") });
    return;
  }
  if (normalizeLiveEventType(existing.eventType) !== values.eventType) {
    if (existing.status === "published") {
      res.status(409).json({
        error: m("workshop.unpublishBeforeTypeChange"),
      });
      return;
    }
    const [payment] = await db
      .select({ id: workshopPaymentsTable.id })
      .from(workshopPaymentsTable)
      .where(eq(workshopPaymentsTable.workshopId, existing.id))
      .limit(1);
    if (payment) {
      res.status(409).json({
        error: m("workshop.paidHistoryNoWebinar"),
      });
      return;
    }
    const [reservation] = await db
      .select({ id: webinarReservationsTable.id })
      .from(webinarReservationsTable)
      .where(eq(webinarReservationsTable.webinarId, existing.id))
      .limit(1);
    if (reservation) {
      res.status(409).json({
        error: m("workshop.reservationsNoWorkshop"),
      });
      return;
    }
  }
  if (values.slug !== params.data.slug) {
    const [owner] = await db.select({ id: workshopsTable.id }).from(workshopsTable).where(eq(workshopsTable.slug, values.slug)).limit(1);
    if (owner) {
      res.status(409).json({ error: m("workshop.slugTaken") });
      return;
    }
  }
  const { accessType: _accessType, ...storedValues } = values;
  const scheduleChanged =
    existing.scheduledAt?.getTime() !== storedValues.scheduledAt?.getTime();
  const workshop = await db.transaction(async (tx) => {
    if (scheduleChanged) {
      // Delivery and cancellation take the same per-learner locks. Locking all
      // reservations before changing the occurrence ensures an old delivery
      // cannot commit after the reset and consume the new reminder.
      await lockAllWebinarReminderReservations(tx, existing.id);
    }
    const [updated] = await tx
      .update(workshopsTable)
      .set(storedValues)
      .where(eq(workshopsTable.id, existing.id))
      .returning();
    if (scheduleChanged) {
      // A reminder describes one scheduled occurrence. Moving that occurrence
      // must make every active reservation eligible for the new reminder
      // window, including rows previously suppressed by an old preference
      // check (the current preference is re-read at delivery time).
      await tx
        .update(webinarReservationsTable)
        .set({
          reminderSentAt: null,
          reminderSuppressedAt: null,
          reminderAttemptedAt: null,
        })
        .where(eq(webinarReservationsTable.webinarId, existing.id));
    }
    return updated;
  });
  const counts = await attendeeCounts([workshop]);
  res.json(
    UpdateCreatorWorkshopResponse.parse(toCreatorWorkshop(workshop, counts.get(workshop.id) ?? 0)),
  );
});

router.delete("/creator/workshops/:slug", async (req: Request, res: Response): Promise<void> => {
  const params = DeleteCreatorWorkshopParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: formatValidationError(params.error, m("subject.workshopParams")) });
    return;
  }
  const [workshop] = await db.select().from(workshopsTable).where(eq(workshopsTable.slug, params.data.slug)).limit(1);
  if (!workshop) {
    res.status(404).json({ error: m("workshop.notFound") });
    return;
  }
  if (workshop.status === "published") {
    res.status(409).json({ error: m("workshop.unpublishBeforeDelete") });
    return;
  }
  const [payment] = await db.select({ id: workshopPaymentsTable.id }).from(workshopPaymentsTable).where(eq(workshopPaymentsTable.workshopId, workshop.id)).limit(1);
  if (payment) {
    res.status(409).json({ error: m("workshop.paidHistoryNoDelete") });
    return;
  }
  await db.delete(workshopsTable).where(eq(workshopsTable.id, workshop.id));
  res.status(204).end();
});

export default router;