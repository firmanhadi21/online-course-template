import {
  CreateLessonVideoUploadUrlBody,
  CreateLessonVideoUploadUrlParams,
  CreateLessonVideoUploadUrlResponse,
  GetLessonVideoParams,
  HeadLessonVideoParams,
} from "@workspace/api-zod";
import { getAuth } from "@clerk/express";
import { db, learningContentTable } from "@workspace/db";
import { Storage } from "@google-cloud/storage";
import { eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";

import {
  isContentAdmin,
  requireAuth,
  requireContentAdmin,
  resolveAuthenticatedUser,
} from "../middlewares/clerkAuthMiddleware";
import { formatValidationError } from "../lib/api-errors";
import { canStreamCourseLesson, hasActiveLifetimePass } from "../lib/course-access";
import { m } from "../lib/i18n";

const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

const router: IRouter = Router();

function privateObjectLocation(courseSlug: string, lessonSlug: string): {
  bucketName: string;
  objectName: string;
} {
  const privateDir = process.env.PRIVATE_OBJECT_DIR;
  if (!privateDir) {
    throw new Error("PRIVATE_OBJECT_DIR is not configured for App Storage");
  }

  const parts = privateDir.replace(/^\/+|\/+$/g, "").split("/");
  const bucketName = parts.shift();
  if (!bucketName || !/^[a-z0-9][a-z0-9._-]*[a-z0-9]$|^[a-z0-9]$/.test(bucketName)) {
    throw new Error("PRIVATE_OBJECT_DIR must be formatted as /bucket/prefix");
  }

  const prefix = parts.join("/");
  const key = `course-videos/${courseSlug}/${lessonSlug}.mp4`;
  return {
    bucketName,
    objectName: prefix ? `${prefix}/${key}` : key,
  };
}

async function signUploadUrl(
  bucketName: string,
  objectName: string,
): Promise<string> {
  const response = await fetch(`${SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method: "PUT",
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`App Storage URL signing failed with status ${response.status}`);
  }

  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("signed_url" in result) ||
    typeof result.signed_url !== "string"
  ) {
    throw new Error("App Storage returned an invalid signed URL response");
  }
  return result.signed_url;
}

async function courseHasLesson(
  req: Request,
  courseSlug: string,
  lessonSlug: string,
  isAuthenticated: boolean,
): Promise<boolean> {
  const [course] = await db
    .select()
    .from(learningContentTable)
    .where(eq(learningContentTable.slug, courseSlug))
    .limit(1);

  if (!course) return false;

  const user = isAuthenticated ? await resolveAuthenticatedUser(req) : undefined;
  let hasFullAccess = Boolean(user) && course.accessLevel === "free";
  if (user && course.accessLevel === "exclusive") {
    hasFullAccess = await hasActiveLifetimePass(user.id) || await isContentAdmin(req);
  }
  return canStreamCourseLesson(course, lessonSlug, hasFullAccess, Boolean(user));
}

router.post(
  "/creator/course-videos/:courseSlug/:lessonSlug/upload-url",
  requireAuth,
  requireContentAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = CreateLessonVideoUploadUrlParams.safeParse(
      req.params,
    );
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.lessonParams")),
      });
      return;
    }

    const parsed = CreateLessonVideoUploadUrlBody.safeParse(
      req.body,
    );
    if (!parsed.success) {
      res.status(400).json({
        error: formatValidationError(parsed.error, m("subject.videoData")),
      });
      return;
    }
    if (parsed.data.size > MAX_VIDEO_BYTES) {
      res.status(400).json({ error: m("video.tooLarge") });
      return;
    }

    const { courseSlug, lessonSlug } = params.data;
    if (!(await courseHasLesson(req, courseSlug, lessonSlug, true))) {
      res.status(404).json({ error: m("video.courseOrLessonNotFound") });
      return;
    }

    try {
      const { bucketName, objectName } = privateObjectLocation(
        courseSlug,
        lessonSlug,
      );
      const uploadUrl = await signUploadUrl(bucketName, objectName);
      res.json(
        CreateLessonVideoUploadUrlResponse.parse({ uploadUrl }),
      );
    } catch (error) {
      req.log.error({ err: error }, "Failed to sign course video upload URL");
      res.status(503).json({
        error: m("video.uploadUrlFailed"),
      });
    }
  },
);

function parseByteRange(
  rangeHeader: string | undefined,
  size: number,
): { start: number; end: number } | null | "invalid" {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) return "invalid";

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return "invalid";
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      start >= size
    ) {
      return "invalid";
    }
    end = Math.min(end, size - 1);
  }
  return { start, end };
}

async function serveLessonVideo(
  req: Request,
  res: Response,
  headOnly: boolean,
): Promise<void> {
  const paramsSchema = headOnly
    ? HeadLessonVideoParams
    : GetLessonVideoParams;
  const params = paramsSchema.safeParse(req.params);
  if (!params.success) {
    res.status(404).json({ error: m("video.lessonNotFound") });
    return;
  }

  const userId = getAuth(req).userId;
  const isAuthenticated = typeof userId === "string" && userId.length > 0;
  res.set("Cache-Control", "private, no-store");
  res.vary("Cookie");
  res.vary("Authorization");

  try {
    const { courseSlug, lessonSlug } = params.data;
    if (!(await courseHasLesson(req, courseSlug, lessonSlug, isAuthenticated))) {
      res.status(404).json({ error: m("video.lessonNotFound") });
      return;
    }

    // Without App Storage no lesson can have an uploaded MP4.
    if (!process.env.PRIVATE_OBJECT_DIR) {
      res.status(404).json({ error: m("video.notFound") });
      return;
    }

    const { bucketName, objectName } = privateObjectLocation(
      courseSlug,
      lessonSlug,
    );
    const file = storage.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    if (!exists) {
      res.status(404).json({ error: m("video.notFound") });
      return;
    }

    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    if (
      metadata.contentType !== "video/mp4" ||
      !Number.isSafeInteger(size) ||
      size < 8 ||
      size > MAX_VIDEO_BYTES
    ) {
      res.status(404).json({ error: m("video.mp4NotFound") });
      return;
    }

    // Check the ISO-BMFF ftyp box signature without buffering the video.
    const [signature] = await file.download({ start: 4, end: 7 });
    if (signature.toString("ascii") !== "ftyp") {
      res.status(404).json({ error: m("video.mp4NotFound") });
      return;
    }

    const range = parseByteRange(req.headers.range, size);
    if (range === "invalid") {
      res.set({
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${size}`,
      });
      res.status(416).end();
      return;
    }

    const partial = range !== null;
    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    res.status(partial ? 206 : 200);
    res.set({
      "Accept-Ranges": "bytes",
      "Cache-Control": isAuthenticated
        ? "private, no-store"
        : "public, max-age=3600",
      "Content-Length": String(end - start + 1),
      "Content-Type": "video/mp4",
      ...(partial ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    });

    if (headOnly) {
      res.end();
      return;
    }

    const stream = partial
      ? file.createReadStream({ start, end })
      : file.createReadStream();
    stream.on("error", (error) => {
      req.log.error({ err: error }, "Failed while streaming course video");
      if (res.headersSent) {
        res.destroy(error);
      } else {
        res.status(500).json({ error: m("video.streamFailed") });
      }
    });
    stream.pipe(res);
  } catch (error) {
    req.log.error({ err: error }, "Failed to retrieve course video");
    if (!res.headersSent) {
      res.status(500).json({ error: m("video.fetchFailed") });
    } else {
      res.destroy(error instanceof Error ? error : undefined);
    }
  }
}

router.head(
  "/course-videos/:courseSlug/:lessonSlug",
  async (req: Request, res: Response): Promise<void> => {
    await serveLessonVideo(req, res, true);
  },
);

router.get(
  "/course-videos/:courseSlug/:lessonSlug",
  async (req: Request, res: Response): Promise<void> => {
    await serveLessonVideo(req, res, false);
  },
);

export default router;