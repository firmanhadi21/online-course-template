import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";

import { blogPostsTable, db } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

import app from "../app";

const testRunId = crypto.randomUUID().slice(0, 8);
const testSlugs = [
  `blog-search-title-${testRunId}`,
  `blog-search-excerpt-${testRunId}`,
  `blog-search-draft-${testRunId}`,
  `blog-search-other-topic-${testRunId}`,
];

async function getBlog(query: string): Promise<{
  status: number;
  body: Array<{ slug: string; title: string; excerpt: string; topic: string; tags: string[] }>;
}> {
  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/blog?${query}`,
    );
    return {
      status: response.status,
      body: (await response.json()) as Array<{
        slug: string;
        title: string;
        excerpt: string;
        topic: string;
        tags: string[];
      }>,
    };
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("GET /api/blog searches title and excerpt case-insensitively without drafts", async () => {
  await db.insert(blogPostsTable).values([
    {
      id: crypto.randomUUID(),
      slug: testSlugs[0],
      title: "Astronomi untuk Pemula",
      excerpt: "Panduan singkat membaca langit malam",
      body: "<p>Artikel terbit.</p>",
      topic: "sains",
      tags: ["bintang", "pemula"],
      author: "Test",
      readingTime: "3 menit baca",
      status: "published",
      publishedAt: new Date("2026-01-04T00:00:00Z"),
    },
    {
      id: crypto.randomUUID(),
      slug: testSlugs[1],
      title: "Catatan Belajar",
      excerpt: "MENGENAL PLANET DAN ORBITNYA",
      body: "<p>Artikel terbit.</p>",
      topic: "sains",
      tags: ["planet", "pemula"],
      author: "Test",
      readingTime: "3 menit baca",
      status: "published",
      publishedAt: new Date("2026-01-03T00:00:00Z"),
    },
    {
      id: crypto.randomUUID(),
      slug: testSlugs[2],
      title: "Draft Astronomi",
      excerpt: "MENGENAL PLANET DAN ORBITNYA",
      body: "<p>Belum terbit.</p>",
      topic: "sains",
      tags: ["planet", "pemula"],
      author: "Test",
      readingTime: "3 menit baca",
      status: "draft",
      publishedAt: null,
    },
    {
      id: crypto.randomUUID(),
      slug: testSlugs[3],
      title: "Astronomi Lanjutan",
      excerpt: "Materi untuk pembaca berpengalaman",
      body: "<p>Artikel terbit.</p>",
      topic: "teknologi",
      tags: ["planet", "lanjutan"],
      author: "Test",
      readingTime: "3 menit baca",
      status: "published",
      publishedAt: new Date("2026-01-02T00:00:00Z"),
    },
  ]);

  try {
    const titleSearch = await getBlog("q=ASTRONOMI");
    assert.equal(titleSearch.status, 200);
    assert.deepEqual(
      titleSearch.body.map((post) => post.slug),
      [testSlugs[0], testSlugs[3]],
    );

    const excerptSearch = await getBlog("q=planet%20dan%20orbitnya");
    assert.equal(excerptSearch.status, 200);
    assert.deepEqual(excerptSearch.body.map((post) => post.slug), [testSlugs[1]]);
    assert.equal(excerptSearch.body.some((post) => post.slug === testSlugs[2]), false);

    const filteredSearch = await getBlog(
      "q=planet%20dan%20orbitnya&topic=sains&tag=pemula",
    );
    assert.equal(filteredSearch.status, 200);
    assert.deepEqual(filteredSearch.body.map((post) => post.slug), [testSlugs[1]]);
  } finally {
    await db
      .delete(blogPostsTable)
      .where(inArray(blogPostsTable.slug, testSlugs));
  }
});