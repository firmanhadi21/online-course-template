import { Router, type IRouter } from "express";
import healthRouter from "./health";
import progressRouter from "./progress";
import coursesRouter from "./courses";
import creatorCoursesRouter from "./creator-courses";
import blogRouter from "./blog";
import paymentsRouter from "./payments";
import workshopsRouter from "./workshops";
import courseVideosRouter from "./course-videos";
import courseResourcesRouter from "./course-resources";
import manualPassGrantsRouter from "./manual-pass-grants";
import adminUsersRouter from "./admin-users";
import adminCourseAnnouncementsRouter from "./admin-course-announcements";
import memberMessagesRouter from "./member-messages";
import discordCommunityRouter from "./discord-community";

const router: IRouter = Router();

router.use(healthRouter);
router.use(progressRouter);
router.use(coursesRouter);
router.use(creatorCoursesRouter);
router.use(blogRouter);
router.use(workshopsRouter);
router.use(paymentsRouter);
router.use(courseVideosRouter);
router.use(courseResourcesRouter);
router.use(manualPassGrantsRouter);
router.use(adminUsersRouter);
router.use(adminCourseAnnouncementsRouter);
router.use(memberMessagesRouter);
router.use(discordCommunityRouter);

export default router;
