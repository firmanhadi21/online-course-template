import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";

import { CreateCreatorWorkshopBody } from "@workspace/api-zod";
import { db, workshopsTable } from "@workspace/db";
import { inArray } from "drizzle-orm";

import app from "../app";
import { hasLiveEventAccess } from "../lib/live-events";

const testRunId = crypto.randomUUID().slice(0, 8);
const publishedSlug = `workshop-public-published-${testRunId}`;
const draftSlug = `workshop-public-draft-${testRunId}`;
const closedSlug = `workshop-public-closed-${testRunId}`;
const memberWebinarSlug = `webinar-member-${testRunId}`;

async function withServer<T>(run: (baseUrl: string) => Promise<T>): Promise<T> {
  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("public workshop endpoints never expose draft workshops", async () => {
  await db.insert(workshopsTable).values([
    {
      id: crypto.randomUUID(),
      slug: publishedSlug,
      title: "Workshop Terbit",
      shortDescription: "Ringkasan terbit",
      description: "Deskripsi lengkap terbit",
      format: "Workshop Daring via Zoom",
      pricingType: "free",
      price: 0,
      availability: "available",
      capacity: null,
      status: "published",
    },
    {
      id: crypto.randomUUID(),
      slug: draftSlug,
      title: "Workshop Draf",
      shortDescription: "Ringkasan draf",
      description: "Deskripsi lengkap draf",
      format: "Workshop Daring via Zoom",
      pricingType: "free",
      price: 0,
      availability: "available",
      capacity: null,
      status: "draft",
    },
    {
      id: crypto.randomUUID(),
      slug: closedSlug,
      title: "Workshop Ditutup",
      shortDescription: "Ringkasan ditutup",
      description: "Deskripsi lengkap ditutup",
      format: "Workshop Daring via Zoom",
      pricingType: "paid",
      price: 150_000,
      availability: "closed",
      capacity: 20,
      status: "published",
    },
    {
      id: crypto.randomUUID(),
      slug: memberWebinarSlug,
      title: "Webinar Khusus Member",
      shortDescription: "Ringkasan webinar",
      description: "Deskripsi webinar",
      format: "Webinar Daring",
      eventType: "webinar",
      pricingType: "member_only",
      price: 0,
      availability: "available",
      capacity: null,
      scheduledAt: new Date("2026-09-10T03:00:00.000Z"),
      hostName: "Host Webinar",
      meetingUrl: "https://meet.example.test/member-room",
      meetingDetails: "Kode akses privat",
      status: "published",
    },
  ]);

  try {
    await withServer(async (baseUrl) => {
      const list = await fetch(`${baseUrl}/api/workshops`);
      assert.equal(list.status, 200);
      const body = (await list.json()) as Array<{ slug: string }>;
      const slugs = body.map((workshop) => workshop.slug);
      assert.ok(slugs.includes(publishedSlug));
      assert.ok(slugs.includes(closedSlug));
      assert.ok(!slugs.includes(memberWebinarSlug));
      assert.ok(!slugs.includes(draftSlug));

      const workshopList = await fetch(`${baseUrl}/api/workshops?eventType=workshop`);
      assert.equal(workshopList.status, 200);
      const workshopBody = (await workshopList.json()) as Array<{ slug: string }>;
      assert.ok(workshopBody.some((workshop) => workshop.slug === publishedSlug));
      assert.ok(!workshopBody.some((workshop) => workshop.slug === memberWebinarSlug));

      const webinarList = await fetch(`${baseUrl}/api/workshops?eventType=webinar`);
      assert.equal(webinarList.status, 200);
      const webinarBody = (await webinarList.json()) as Array<{
        slug: string;
        meetingUrl: string | null;
        meetingDetails: string | null;
        hasAccess: boolean;
        isLocked: boolean;
      }>;
      const memberWebinar = webinarBody.find(
        (webinar) => webinar.slug === memberWebinarSlug,
      );
      assert.ok(memberWebinar);
      assert.equal(memberWebinar.hasAccess, false);
      assert.equal(memberWebinar.isLocked, true);
      assert.equal(memberWebinar.meetingUrl, null);
      assert.equal(memberWebinar.meetingDetails, null);

      const publishedDetail = await fetch(`${baseUrl}/api/workshops/${publishedSlug}`);
      assert.equal(publishedDetail.status, 200);

      const memberDetail = await fetch(
        `${baseUrl}/api/workshops/${memberWebinarSlug}`,
      );
      assert.equal(memberDetail.status, 200);
      const memberDetailBody = (await memberDetail.json()) as {
        accessType: string;
        meetingUrl: string | null;
        meetingDetails: string | null;
        hasAccess: boolean;
      };
      assert.equal(memberDetailBody.accessType, "member_only");
      assert.equal(memberDetailBody.hasAccess, false);
      assert.equal(memberDetailBody.meetingUrl, null);
      assert.equal(memberDetailBody.meetingDetails, null);

      const draftDetail = await fetch(`${baseUrl}/api/workshops/${draftSlug}`);
      assert.equal(draftDetail.status, 404);
    });
  } finally {
    await db
      .delete(workshopsTable)
      .where(
        inArray(workshopsTable.slug, [
          publishedSlug,
          draftSlug,
          closedSlug,
          memberWebinarSlug,
        ]),
      );
  }
});

test("member-only webinar access requires an active Learning Pass", () => {
  assert.equal(
    hasLiveEventAccess({
      eventType: "webinar",
      accessType: "member_only",
      hasLearningPass: false,
    }),
    false,
  );
  assert.equal(
    hasLiveEventAccess({
      eventType: "webinar",
      accessType: "member_only",
      hasLearningPass: true,
    }),
    true,
  );
  assert.equal(
    hasLiveEventAccess({
      eventType: "webinar",
      accessType: "free",
      hasLearningPass: false,
    }),
    true,
  );
});

test("creator workshop endpoints require authentication", async () => {
  await withServer(async (baseUrl) => {
    const list = await fetch(`${baseUrl}/api/creator/workshops`);
    assert.equal(list.status, 401);

    const create = await fetch(`${baseUrl}/api/creator/workshops`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(create.status, 401);
  });
});

test("the 'Workshop Baru' draft payload passes creator workshop input validation", () => {
  // Mirrors the exact payload artifacts/learnspace/src/pages/creator/workshop-dashboard.tsx
  // sends when a creator clicks "Workshop Baru". A prior regression sent empty
  // shortDescription/description strings here, which the API rejects with 400
  // (minLength: 1 in lib/api-spec/openapi.yaml) before the creator ever reaches
  // the editor -- this guards against that regression recurring.
  const draftPayload = {
    slug: `workshop-${Date.now()}`,
    title: "Workshop Tanpa Judul",
    shortDescription: "Ringkasan belum diisi.",
    description: "Deskripsi belum diisi.",
    format: "Workshop Daring via Zoom",
    eventType: "workshop",
    pricingType: "free",
    accessType: "free",
    price: 0,
    availability: "upcoming",
    capacity: null,
    scheduledAt: null,
    hostName: null,
    meetingUrl: null,
    meetingDetails: null,
    status: "draft",
  };

  const result = CreateCreatorWorkshopBody.safeParse(draftPayload);
  assert.equal(result.success, true);
});

test("creator workshop input validation rejects empty short description or description", () => {
  const emptyShortDescription = {
    slug: "workshop-empty-fields",
    title: "Workshop Tanpa Judul",
    shortDescription: "",
    description: "Deskripsi belum diisi.",
    format: "Workshop Daring via Zoom",
    eventType: "workshop",
    pricingType: "free",
    accessType: "free",
    price: 0,
    availability: "upcoming",
    capacity: null,
    scheduledAt: null,
    hostName: null,
    meetingUrl: null,
    meetingDetails: null,
    status: "draft",
  };
  assert.equal(CreateCreatorWorkshopBody.safeParse(emptyShortDescription).success, false);

  const emptyDescription = { ...emptyShortDescription, shortDescription: "Ringkasan belum diisi.", description: "" };
  assert.equal(CreateCreatorWorkshopBody.safeParse(emptyDescription).success, false);
});

test("webinar draft payload passes validation without meeting details", () => {
  const result = CreateCreatorWorkshopBody.safeParse({
    slug: "webinar-draft",
    title: "Webinar Tanpa Judul",
    shortDescription: "Ringkasan belum diisi.",
    description: "Deskripsi belum diisi.",
    format: "Webinar Daring",
    eventType: "webinar",
    pricingType: "free",
    accessType: "member_only",
    price: 0,
    availability: "upcoming",
    capacity: null,
    scheduledAt: null,
    hostName: null,
    meetingUrl: null,
    meetingDetails: null,
    status: "draft",
  });
  assert.equal(result.success, true);
});
