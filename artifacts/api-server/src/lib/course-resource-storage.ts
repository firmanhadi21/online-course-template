import { Storage } from "@google-cloud/storage";
import { db, courseResourcesTable } from "@workspace/db";
import { and, eq, lt } from "drizzle-orm";
import { logger } from "./logger";

const SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
const CLEANUP_GRACE_MS = 30 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${SIDECAR_ENDPOINT}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function privateLocation(): { bucketName: string; prefix: string } {
  const privateDir = process.env.PRIVATE_OBJECT_DIR;
  if (!privateDir) throw new Error("PRIVATE_OBJECT_DIR is not configured for App Storage");
  const [bucketName, ...parts] = privateDir.replace(/^\/+|\/+$/g, "").split("/");
  if (!bucketName || !/^[a-z0-9][a-z0-9._-]*[a-z0-9]$|^[a-z0-9]$/.test(bucketName)) {
    throw new Error("PRIVATE_OBJECT_DIR must be formatted as /bucket/prefix");
  }
  return { bucketName, prefix: parts.join("/") };
}

export function courseResourceObjectName(courseSlug: string, resourceId: string): string {
  const { prefix } = privateLocation();
  const key = `course-resources/${courseSlug}/${resourceId}`;
  return prefix ? `${prefix}/${key}` : key;
}

export function courseResourceFile(objectName: string) {
  const { bucketName, prefix } = privateLocation();
  const base = prefix ? `${prefix}/course-resources/` : "course-resources/";
  if (!objectName.startsWith(base)) throw new Error("Invalid course resource object path");
  return storage.bucket(bucketName).file(objectName);
}

export async function signCourseResourceUpload(objectName: string): Promise<string> {
  const { bucketName } = privateLocation();
  // Validate the stored object path before asking App Storage to sign a write to it.
  courseResourceFile(objectName);
  const response = await fetch(`${SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method: "PUT",
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`App Storage URL signing failed (${response.status})`);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("signed_url" in result) ||
    typeof result.signed_url !== "string"
  ) {
    throw new Error("App Storage returned an invalid upload URL");
  }
  return result.signed_url;
}

export async function removeStoredCourseResourceFiles(courseSlug: string): Promise<void> {
  const resources = await db
    .select({ kind: courseResourcesTable.kind, objectName: courseResourcesTable.objectName })
    .from(courseResourcesTable)
    .where(eq(courseResourcesTable.courseSlug, courseSlug));
  // Keep DB records until every object is removed. A retry can finish after a partial failure.
  for (const resource of resources) {
    if (resource.kind === "link") continue;
    if (!resource.objectName) throw new Error("Course file is missing its storage object name");
    await courseResourceFile(resource.objectName).delete({ ignoreNotFound: true });
  }
}

async function cleanupAbandonedCourseResources(): Promise<void> {
  // A signed PUT expires after 15 minutes. Wait twice as long before touching
  // incomplete or unreferenced objects so an active upload is never removed.
  const cutoff = new Date(Date.now() - CLEANUP_GRACE_MS);
  const expired = await db
    .select({ id: courseResourcesTable.id, objectName: courseResourcesTable.objectName })
    .from(courseResourcesTable)
    .where(and(
      eq(courseResourcesTable.kind, "file"),
      eq(courseResourcesTable.status, "pending"),
      lt(courseResourcesTable.createdAt, cutoff),
    ));

  for (const resource of expired) {
    if (!resource.objectName) {
      logger.error({ resourceId: resource.id }, "Pending course file has no storage object");
      continue;
    }
    try {
      await courseResourceFile(resource.objectName).delete({ ignoreNotFound: true });
      await db.delete(courseResourcesTable).where(and(
        eq(courseResourcesTable.id, resource.id),
        eq(courseResourcesTable.status, "pending"),
        lt(courseResourcesTable.createdAt, cutoff),
      ));
    } catch (error) {
      logger.error({ err: error, resourceId: resource.id }, "Failed to remove abandoned course upload");
    }
  }

  // Deleting a course/resource cannot revoke a signed PUT already issued to the
  // browser. A late PUT may recreate its object after its DB row is gone.
  // Reconcile the private course-resources prefix to remove those objects too.
  const referenced = new Set((await db
    .select({ objectName: courseResourcesTable.objectName })
    .from(courseResourcesTable)).map((resource) => resource.objectName)
    .filter((name): name is string => name !== null));
  const { bucketName, prefix } = privateLocation();
  const objectPrefix = prefix ? `${prefix}/course-resources/` : "course-resources/";
  for await (const file of storage.bucket(bucketName).getFilesStream({ prefix: objectPrefix })) {
    if (referenced.has(file.name)) continue;
    const createdAt = Date.parse(String(file.metadata.timeCreated ?? ""));
    if (!Number.isFinite(createdAt) || createdAt >= cutoff.getTime()) continue;
    try {
      await file.delete({ ignoreNotFound: true });
    } catch (error) {
      logger.error({ err: error, objectName: file.name }, "Failed to remove unreferenced course file");
    }
  }
}

export function startCourseResourceCleanupScheduler(): void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await cleanupAbandonedCourseResources();
    } catch (error) {
      logger.error({ err: error }, "Course file cleanup failed");
    } finally {
      running = false;
    }
  };
  void run();
  setInterval(() => void run(), CLEANUP_INTERVAL_MS).unref();
}