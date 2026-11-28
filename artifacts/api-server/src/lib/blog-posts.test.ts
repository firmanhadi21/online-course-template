import assert from "node:assert/strict";
import test from "node:test";

import { site } from "@workspace/site-config";
import { sanitizeBlogHtml, sanitizeCreatorBlogPost, validateCreatorBlogPost } from "./blog-posts";
import { m } from "./i18n";

const basePost = {
  slug: "contoh-artikel",
  title: "Contoh artikel",
  excerpt: "Ringkasan singkat",
  body: "<p>Isi artikel</p>",
  topic: "SIG",
  tags: ["sig"],
  author: "Test Author",
  readingTime: "4 menit baca",
  coverImage: null,
  status: "published" as const,
};

test("blog sanitizer removes executable HTML and unsafe URLs", () => {
  const html = sanitizeBlogHtml(
    '<p>Halo <script>alert(1)</script><a href="javascript:alert(1)">tautan</a><img src="https://example.com/a.png" onerror="alert(1)"></p>',
  );
  assert.equal(html.includes("script"), false);
  assert.equal(html.includes("javascript:"), false);
  assert.equal(html.includes("onerror"), false);
  assert.match(html, /https:\/\/example.com\/a.png/);
});

test("published blog posts require readable content", () => {
  const result = validateCreatorBlogPost(sanitizeCreatorBlogPost({
    ...basePost,
    body: "<script>alert(1)</script>",
  }));
  assert.ok(result.includes(m("blog.bodyRequired")));
});

test("blog input normalizes tags and strips unsafe cover URLs", () => {
  const result = sanitizeCreatorBlogPost({
    ...basePost,
    tags: [" SIG ", "sig", "Data"],
    coverImage: "javascript:alert(1)",
  });
  assert.deepEqual(result.tags, ["SIG", "sig", "Data"]);
  assert.equal(result.coverImage, null);
});

test("blog input keeps the given author and falls back to the site owner when it is blank", () => {
  assert.equal(sanitizeCreatorBlogPost({ ...basePost, author: "  Jane Writer " }).author, "Jane Writer");
  assert.equal(sanitizeCreatorBlogPost({ ...basePost, author: "   " }).author, site.owner);
});
