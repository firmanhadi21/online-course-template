import { courseAnnouncementDeliveriesTable, courseAnnouncementsTable, learningContentTable } from "@workspace/db";
import { sql } from "drizzle-orm";

// A real first-publication announcement can recover dates for older courses.
// Non-sending catalogue baselines must not make older courses appear new.
export const recordedCoursePublicationDate = sql<Date | null>`coalesce(
  ${learningContentTable.publishedAt},
  (select case when exists (
    select 1 from ${courseAnnouncementDeliveriesTable}
    where ${courseAnnouncementDeliveriesTable.courseId} = ${courseAnnouncementsTable.courseId}
  ) then ${courseAnnouncementsTable.publishedAt} else ${learningContentTable.createdAt} end
  from ${courseAnnouncementsTable}
  where ${courseAnnouncementsTable.courseId} = ${learningContentTable.id})
)`.mapWith({
  mapFromDriverValue: (value: string | null) => value === null ? null : new Date(value),
});
