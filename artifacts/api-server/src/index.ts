import app from "./app";
import { logger } from "./lib/logger";
import { startStalePaymentReconciliationScheduler } from "./lib/payment-reconciliation";
import { startWebinarReminderScheduler } from "./lib/webinar-reminders";
import { startCourseResourceCleanupScheduler } from "./lib/course-resource-storage";
import { startCourseAnnouncementScheduler } from "./lib/course-announcements";
import { startMemberMessageScheduler } from "./lib/member-messages";
import { startDiscordCommunityScheduler } from "./lib/discord-community";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

startStalePaymentReconciliationScheduler();
startWebinarReminderScheduler();
startCourseResourceCleanupScheduler();
startCourseAnnouncementScheduler();
startMemberMessageScheduler();
startDiscordCommunityScheduler();
