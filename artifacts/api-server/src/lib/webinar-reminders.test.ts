import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  db,
  pool,
  usersTable,
  webinarReservationsTable,
  workshopsTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

import {
  deliverDueWebinarReminders,
  lockAllWebinarReminderReservations,
  lockWebinarReminderReservation,
  workshopUpdatesEnabled,
} from "./webinar-reminders";

const userIds: string[] = [];
const webinarIds: string[] = [];
const reservationIds: string[] = [];

async function createReservation(label: string, scheduledAt: Date) {
  const userId = `webinar-reminder-${label}-${crypto.randomUUID()}`;
  const webinarId = crypto.randomUUID();
  const reservationId = crypto.randomUUID();
  userIds.push(userId);
  webinarIds.push(webinarId);
  reservationIds.push(reservationId);

  await db.insert(usersTable).values({
    id: userId,
    email: `${userId}@example.test`,
  });
  await db.insert(workshopsTable).values({
    id: webinarId,
    slug: `webinar-reminder-${label}-${webinarId}`,
    title: `Webinar ${label}`,
    shortDescription: "Ringkasan webinar",
    description: "Deskripsi webinar",
    format: "Webinar Daring",
    eventType: "webinar",
    pricingType: "free",
    price: 0,
    availability: "upcoming",
    scheduledAt,
    hostName: "Host Test",
    meetingUrl: "https://meet.example.test/room",
    status: "published",
  });
  await db.insert(webinarReservationsTable).values({
    id: reservationId,
    webinarId,
    userId,
    clerkUserId: `clerk-${userId}`,
  });
  return reservationId;
}

async function reservation(id: string) {
  return (
    await db
      .select()
      .from(webinarReservationsTable)
      .where(eq(webinarReservationsTable.id, id))
      .limit(1)
  )[0];
}

before(async () => {
  await pool.query("select 1");
});

after(async () => {
  if (reservationIds.length) {
    await db
      .delete(webinarReservationsTable)
      .where(inArray(webinarReservationsTable.id, reservationIds));
  }
  if (webinarIds.length) {
    await db.delete(workshopsTable).where(inArray(workshopsTable.id, webinarIds));
  }
  if (userIds.length) {
    await db.delete(usersTable).where(inArray(usersTable.id, userIds));
  }
  await pool.end();
});

describe("webinar reminder preferences", () => {
  it("defaults event reminders on and honors an explicit workshop update opt-out", () => {
    assert.equal(workshopUpdatesEnabled(undefined), true);
    assert.equal(workshopUpdatesEnabled({ notificationPreferences: {} }), true);
    assert.equal(
      workshopUpdatesEnabled({
        notificationPreferences: { workshopUpdates: false },
      }),
      false,
    );
    assert.equal(
      workshopUpdatesEnabled({
        notificationPreferences: { workshopUpdates: true },
      }),
      true,
    );
  });
});

describe("webinar reminder delivery", { concurrency: 1 }, () => {
  it("delivers a due reservation once and does not resend it", async () => {
    const id = await createReservation("sent", new Date(Date.now() + 60 * 60_000));
    const calls: string[] = [];
    const first = await deliverDueWebinarReminders(
      async (row) => {
        calls.push(row.id);
        return "sent";
      },
      10,
      [id],
    );
    assert.deepEqual(calls, [id]);
    assert.equal(first.delivered, 1);
    assert.ok((await reservation(id))?.reminderSentAt);

    const second = await deliverDueWebinarReminders(
      async () => {
        throw new Error("an already sent reminder must not be attempted again");
      },
      10,
      [id],
    );
    assert.equal(second.attempted, 0);
  });

  it("resolves an opted-out reminder without sending it", async () => {
    const id = await createReservation("suppressed", new Date(Date.now() + 2 * 60 * 60_000));
    const result = await deliverDueWebinarReminders(
      async () => "suppressed",
      10,
      [id],
    );
    assert.equal(result.suppressed, 1);
    assert.equal((await reservation(id))?.reminderSentAt, null);
    assert.ok((await reservation(id))?.reminderSuppressedAt);
  });

  it("retries a failed send and ignores webinars outside the 24-hour window", async () => {
    const retryId = await createReservation("retry", new Date(Date.now() + 3 * 60 * 60_000));
    const laterId = await createReservation("later", new Date(Date.now() + 48 * 60 * 60_000));
    let attempts = 0;
    const failed = await deliverDueWebinarReminders(
      async () => {
        attempts += 1;
        throw new Error("Resend unavailable");
      },
      10,
      [retryId, laterId],
    );
    assert.equal(failed.failed, 1);
    assert.equal(attempts, 1);
    assert.equal((await reservation(retryId))?.reminderSentAt, null);
    assert.ok((await reservation(retryId))?.reminderAttemptedAt);
    assert.equal((await reservation(laterId))?.reminderAttemptedAt, null);

    const retried = await deliverDueWebinarReminders(
      async () => "sent",
      10,
      [retryId, laterId],
    );
    assert.equal(retried.delivered, 1);
    assert.ok((await reservation(retryId))?.reminderSentAt);
    assert.equal((await reservation(laterId))?.reminderSentAt, null);
  });

  it("serializes concurrent workers so one reservation sends only once", async () => {
    const id = await createReservation("concurrent", new Date(Date.now() + 4 * 60 * 60_000));
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const firstStartedPromise = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const releaseFirstPromise = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const notify = async () => {
      calls += 1;
      if (calls === 1) {
        firstStarted();
        await releaseFirstPromise;
      }
      return "sent" as const;
    };

    const firstWorker = deliverDueWebinarReminders(notify, 10, [id]);
    await firstStartedPromise;
    const secondWorker = deliverDueWebinarReminders(notify, 10, [id]);
    releaseFirst();
    const results = await Promise.all([firstWorker, secondWorker]);

    assert.equal(calls, 1);
    assert.equal(results.reduce((total, result) => total + result.delivered, 0), 1);
    assert.ok((await reservation(id))?.reminderSentAt);
  });

  it("does not send when cancellation commits before a waiting reminder worker", async () => {
    const id = await createReservation("cancel-race", new Date(Date.now() + 5 * 60 * 60_000));
    const row = await reservation(id);
    assert.ok(row);

    let releaseCancellation!: () => void;
    let cancellationLocked!: () => void;
    const cancellationLockedPromise = new Promise<void>((resolve) => {
      cancellationLocked = resolve;
    });
    const releaseCancellationPromise = new Promise<void>((resolve) => {
      releaseCancellation = resolve;
    });
    const cancellation = db.transaction(async (tx) => {
      await lockWebinarReminderReservation(tx, row.webinarId, row.userId);
      cancellationLocked();
      await releaseCancellationPromise;
      await tx
        .delete(webinarReservationsTable)
        .where(eq(webinarReservationsTable.id, id));
    });
    await cancellationLockedPromise;

    let calls = 0;
    const worker = deliverDueWebinarReminders(
      async () => {
        calls += 1;
        return "sent";
      },
      10,
      [id],
    );
    releaseCancellation();
    await cancellation;
    const result = await worker;

    assert.equal(calls, 0);
    assert.equal(result.attempted, 0);
    assert.equal(await reservation(id), undefined);
  });

  it("keeps a rescheduled occurrence eligible when delivery held the old schedule lock", async () => {
    const id = await createReservation("reschedule-race", new Date(Date.now() + 6 * 60 * 60_000));
    const row = await reservation(id);
    assert.ok(row);

    let releaseDelivery!: () => void;
    let deliveryStarted!: () => void;
    const deliveryStartedPromise = new Promise<void>((resolve) => {
      deliveryStarted = resolve;
    });
    const releaseDeliveryPromise = new Promise<void>((resolve) => {
      releaseDelivery = resolve;
    });
    const delivery = deliverDueWebinarReminders(
      async () => {
        deliveryStarted();
        await releaseDeliveryPromise;
        return "sent";
      },
      10,
      [id],
    );
    await deliveryStartedPromise;

    const newSchedule = new Date(Date.now() + 48 * 60 * 60_000);
    const reschedule = db.transaction(async (tx) => {
      await lockAllWebinarReminderReservations(tx, row.webinarId);
      await tx
        .update(workshopsTable)
        .set({ scheduledAt: newSchedule })
        .where(eq(workshopsTable.id, row.webinarId));
      await tx
        .update(webinarReservationsTable)
        .set({
          reminderSentAt: null,
          reminderSuppressedAt: null,
          reminderAttemptedAt: null,
        })
        .where(eq(webinarReservationsTable.webinarId, row.webinarId));
    });

    releaseDelivery();
    const [deliveryResult] = await Promise.all([delivery, reschedule]);
    assert.equal(deliveryResult.delivered, 1);
    const afterReschedule = await reservation(id);
    assert.equal(afterReschedule?.reminderSentAt, null);
    assert.equal(afterReschedule?.reminderSuppressedAt, null);
    assert.equal(afterReschedule?.reminderAttemptedAt, null);

    const tooEarlyForNewOccurrence = await deliverDueWebinarReminders(
      async () => {
        throw new Error("the new occurrence is still outside the reminder window");
      },
      10,
      [id],
    );
    assert.equal(tooEarlyForNewOccurrence.attempted, 0);
  });
});