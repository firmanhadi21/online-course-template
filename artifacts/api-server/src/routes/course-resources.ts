import {
  CompleteCourseResourceUploadParams,
  CompleteCourseResourceUploadResponse,
  CreateCourseResourceLinkBody,
  CreateCourseResourceLinkParams,
  CreateCourseResourceLinkResponse,
  DeleteCreatorCourseResourceParams,
  DownloadCourseResourceParams,
  ListCourseResourcesParams,
  ListCourseResourcesResponse,
  ListCreatorCourseResourcesParams,
  ListCreatorCourseResourcesResponse,
  RequestCourseResourceUploadBody,
  RequestCourseResourceUploadParams,
  RequestCourseResourceUploadResponse,
} from "@workspace/api-zod";
import { courseResourcesTable, db, learningContentTable, type CourseResource } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { evaluateCourseAccess, type CourseAccessLevel } from "../lib/course-access";
import { formatValidationError } from "../lib/api-errors";
import {
  courseResourceFile,
  courseResourceObjectName,
  signCourseResourceUpload,
} from "../lib/course-resource-storage";
import {
  isContentAdmin,
  requireAuth,
  requireContentAdmin,
  resolveAuthenticatedUser,
} from "../middlewares/clerkAuthMiddleware";
import { m } from "../lib/i18n";

const router: IRouter = Router();
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  "pdf", "csv", "tsv", "json", "geojson", "zip", "gpkg", "parquet",
  "tif", "tiff", "vrt", "asc", "shp", "shx", "dbf", "prj", "cpg",
  "qgs", "qgz", "qml", "model3", "kml", "kmz", "nc",
  "xlsx", "xls", "docx", "pptx", "txt", "md", "png", "jpg", "jpeg",
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validFileName(name: string): boolean {
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return (
    name.trim() === name &&
    name !== "." &&
    name !== ".." &&
    !/[\\/\x00-\x1f\x7f]/.test(name) &&
    Boolean(extension && ALLOWED_EXTENSIONS.has(extension))
  );
}

function toResource(resource: CourseResource) {
  if (resource.kind === "link" &&
    (!resource.externalUrl || !normalizeCourseResourceUrl(resource.externalUrl))) {
    throw new Error(`Course link ${resource.id} has an invalid URL`);
  }
  if (resource.kind === "file" &&
    (!resource.objectName || !resource.fileName || resource.sizeBytes === null)) {
    throw new Error(`Course file ${resource.id} has incomplete metadata`);
  }
  return {
    id: resource.id,
    title: resource.title,
    description: resource.description,
    kind: resource.kind,
    fileName: resource.fileName,
    sizeBytes: resource.sizeBytes,
    status: resource.status,
    createdAt: resource.createdAt.toISOString(),
    downloadUrl: resource.kind === "file" ? `/api/course-resources/${resource.id}/download` : null,
    externalUrl: resource.kind === "link" ? resource.externalUrl : null,
  };
}

export function normalizeCourseResourceUrl(value: string): string | undefined {
  if (/[\x00-\x20\x7f]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password ||
      url.href.length > 2048) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function privateResponse(res: Response): void {
  res.set("Cache-Control", "private, no-store");
  res.vary("Cookie");
  res.vary("Authorization");
}

async function courseForSlug(slug: string) {
  const [course] = await db.select().from(learningContentTable)
    .where(eq(learningContentTable.slug, slug)).limit(1);
  return course;
}

router.get(
  "/creator/courses/:slug/resources",
  requireAuth,
  requireContentAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = ListCreatorCourseResourcesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: formatValidationError(params.error, m("subject.courseParams")) });
      return;
    }
    if (!(await courseForSlug(params.data.slug))) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }
    const resources = await db.select().from(courseResourcesTable)
      .where(eq(courseResourcesTable.courseSlug, params.data.slug))
      .orderBy(desc(courseResourcesTable.createdAt));
    privateResponse(res);
    res.json(ListCreatorCourseResourcesResponse.parse(resources.map(toResource)));
  },
);

router.post(
  "/creator/courses/:slug/resources/links",
  requireAuth,
  requireContentAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = CreateCourseResourceLinkParams.safeParse(req.params);
    const parsed = CreateCourseResourceLinkBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({ error: m("resources.invalidLink") });
      return;
    }
    const title = parsed.data.title.trim();
    const description = parsed.data.description?.trim() ?? "";
    const externalUrl = normalizeCourseResourceUrl(parsed.data.externalUrl);
    if (!title || !externalUrl) {
      res.status(400).json({ error: m("resources.linkRequired") });
      return;
    }
    if (!(await courseForSlug(params.data.slug))) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }
    const [resource] = await db.insert(courseResourcesTable).values({
      id: randomUUID(), courseSlug: params.data.slug, kind: "link",
      title, description, externalUrl, status: "ready",
    }).returning();
    privateResponse(res);
    res.status(201).json(CreateCourseResourceLinkResponse.parse(toResource(resource)));
  },
);

router.post(
  "/creator/courses/:slug/resources/upload-url",
  requireAuth,
  requireContentAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = RequestCourseResourceUploadParams.safeParse(req.params);
    const parsed = RequestCourseResourceUploadBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: formatValidationError(params.error, m("subject.courseParams")) });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: formatValidationError(parsed.error, m("subject.fileData")) });
      return;
    }
    const { slug } = params.data;
    const { fileName, sizeBytes } = parsed.data;
    const title = parsed.data.title.trim();
    const description = parsed.data.description?.trim() ?? "";
    if (!validFileName(fileName) || !title || sizeBytes > MAX_FILE_BYTES) {
      res.status(400).json({ error: m("resources.invalidFile") });
      return;
    }
    if (!(await courseForSlug(slug))) {
      res.status(404).json({ error: m("course.notFound") });
      return;
    }

    try {
      const id = randomUUID();
      const objectName = courseResourceObjectName(slug, id);
      const uploadUrl = await signCourseResourceUpload(objectName);
      await db.insert(courseResourcesTable).values({
        id, courseSlug: slug, kind: "file", title, description, fileName, objectName, sizeBytes,
        status: "pending",
      });
      privateResponse(res);
      res.json(RequestCourseResourceUploadResponse.parse({ id, uploadUrl }));
    } catch (error) {
      req.log.error({ err: error }, "Failed to prepare course resource upload");
      res.status(503).json({ error: m("resources.uploadUnavailable") });
    }
  },
);

router.post(
  "/creator/courses/:slug/resources/:resourceId/complete",
  requireAuth,
  requireContentAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = CompleteCourseResourceUploadParams.safeParse(req.params);
    if (!params.success || !UUID_PATTERN.test(params.data.resourceId)) {
      res.status(400).json({ error: m("resources.invalidFileParams") });
      return;
    }
    const [resource] = await db.select().from(courseResourcesTable)
      .where(and(
        eq(courseResourcesTable.id, params.data.resourceId),
        eq(courseResourcesTable.courseSlug, params.data.slug),
      )).limit(1);
    if (!resource || resource.kind !== "file" || !resource.objectName || resource.sizeBytes === null) {
      res.status(404).json({ error: m("resources.courseFileNotFound") });
      return;
    }
    if (resource.status === "ready") {
      res.json(CompleteCourseResourceUploadResponse.parse(toResource(resource)));
      return;
    }
    try {
      const file = courseResourceFile(resource.objectName);
      const [exists] = await file.exists();
      if (!exists) {
        res.status(400).json({ error: m("resources.uploadIncomplete") });
        return;
      }
      const [metadata] = await file.getMetadata();
      if (Number(metadata.size) !== resource.sizeBytes) {
        res.status(400).json({ error: m("resources.sizeMismatch") });
        return;
      }
      const [updated] = await db.update(courseResourcesTable).set({ status: "ready" })
        .where(eq(courseResourcesTable.id, resource.id)).returning();
      privateResponse(res);
      res.json(CompleteCourseResourceUploadResponse.parse(toResource(updated)));
    } catch (error) {
      req.log.error({ err: error }, "Failed to complete course resource upload");
      res.status(503).json({ error: m("resources.verifyFailed") });
    }
  },
);

router.delete(
  "/creator/courses/:slug/resources/:resourceId",
  requireAuth,
  requireContentAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = DeleteCreatorCourseResourceParams.safeParse(req.params);
    if (!params.success || !UUID_PATTERN.test(params.data.resourceId)) {
      res.status(400).json({ error: m("resources.invalidFileParams") });
      return;
    }
    const [resource] = await db.select().from(courseResourcesTable)
      .where(and(
        eq(courseResourcesTable.id, params.data.resourceId),
        eq(courseResourcesTable.courseSlug, params.data.slug),
      )).limit(1);
    if (!resource) {
      res.status(404).json({ error: m("resources.courseFileNotFound") });
      return;
    }
    try {
      if (resource.kind === "file") {
        if (!resource.objectName) throw new Error("Course file has no storage object");
        await courseResourceFile(resource.objectName).delete({ ignoreNotFound: true });
      }
      await db.delete(courseResourcesTable).where(eq(courseResourcesTable.id, resource.id));
      res.status(204).end();
    } catch (error) {
      req.log.error({ err: error }, "Failed to delete course resource");
      res.status(503).json({ error: m("resources.deleteFailed") });
    }
  },
);

router.get(
  "/courses/:slug/resources",
  async (req: Request, res: Response): Promise<void> => {
    const params = ListCourseResourcesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: m("course.invalidParams") });
      return;
    }
    const course = await courseForSlug(params.data.slug);
    const user = await resolveAuthenticatedUser(req);
    if (!course || course.status !== "published" || !user ||
      !(await evaluateCourseAccess({
        accessLevel: course.accessLevel as CourseAccessLevel,
        userId: user.id,
        isCreator: await isContentAdmin(req),
      }))) {
      privateResponse(res);
      res.status(404).json({ error: m("course.notFound") });
      return;
    }
    const resources = await db.select().from(courseResourcesTable)
      .where(and(
        eq(courseResourcesTable.courseSlug, course.slug),
        eq(courseResourcesTable.status, "ready"),
      )).orderBy(desc(courseResourcesTable.createdAt));
    privateResponse(res);
    res.json(ListCourseResourcesResponse.parse(resources.map(toResource)));
  },
);

router.get(
  "/course-resources/:resourceId/download",
  async (req: Request, res: Response): Promise<void> => {
    const params = DownloadCourseResourceParams.safeParse(req.params);
    privateResponse(res);
    if (!params.success || !UUID_PATTERN.test(params.data.resourceId)) {
      res.status(404).json({ error: m("resources.fileNotFound") });
      return;
    }
    const [resource] = await db.select().from(courseResourcesTable)
      .where(and(
        eq(courseResourcesTable.id, params.data.resourceId),
        eq(courseResourcesTable.status, "ready"),
      )).limit(1);
    const course = resource ? await courseForSlug(resource.courseSlug) : undefined;
    const user = await resolveAuthenticatedUser(req);
    if (!resource || resource.kind !== "file" || !resource.objectName ||
      !resource.fileName || resource.sizeBytes === null || !course || !user) {
      res.status(404).json({ error: m("resources.fileNotFound") });
      return;
    }
    const isCreator = await isContentAdmin(req);
    if (
      (course.status !== "published" && !isCreator) ||
      (course.status === "published" && !(await evaluateCourseAccess({
        accessLevel: course.accessLevel as CourseAccessLevel,
        userId: user.id,
        isCreator,
      })))
    ) {
      res.status(404).json({ error: m("resources.fileNotFound") });
      return;
    }
    try {
      const file = courseResourceFile(resource.objectName);
      const [exists] = await file.exists();
      if (!exists) {
        res.status(404).json({ error: m("resources.fileNotFound") });
        return;
      }
      const [metadata] = await file.getMetadata();
      if (Number(metadata.size) !== resource.sizeBytes) {
        res.status(404).json({ error: m("resources.fileUnavailable") });
        return;
      }
      const asciiName = resource.fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
      const encodedName = encodeURIComponent(resource.fileName)
        .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
      res.set({
        "Content-Type": "application/octet-stream",
        "Content-Length": String(resource.sizeBytes),
        "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
        "X-Content-Type-Options": "nosniff",
      });
      const stream = file.createReadStream();
      stream.on("error", (error) => {
        req.log.error({ err: error }, "Failed while streaming course resource");
        if (res.headersSent) res.destroy(error);
        else res.status(500).json({ error: m("resources.downloadFailed") });
      });
      stream.pipe(res);
    } catch (error) {
      req.log.error({ err: error }, "Failed to download course resource");
      if (!res.headersSent) res.status(503).json({ error: m("resources.downloadFailed") });
      else res.destroy(error instanceof Error ? error : undefined);
    }
  },
);

export default router;