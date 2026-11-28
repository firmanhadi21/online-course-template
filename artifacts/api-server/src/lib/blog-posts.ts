import type { BlogPostInput } from "@workspace/api-zod";
import { site } from "@workspace/site-config";
import { m } from "./i18n";

const ALLOWED_TAGS = new Set([
  "a",
  "blockquote",
  "br",
  "code",
  "em",
  "h2",
  "h3",
  "h4",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "strong",
  "ul",
]);

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

function getAttribute(token: string, name: string): string | null {
  const expression = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`,
    "i",
  );
  const match = token.match(expression);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

function getSafeUrl(value: string | null, image = false): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && (!image || url.protocol !== "http:")) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function sanitizeBlogHtml(input: string): string {
  const content = input.replace(
    /<\s*(script|style|iframe|object|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    "",
  );
  const tagPattern = /<[^>]*>/g;
  let cursor = 0;
  let output = "";

  for (const match of content.matchAll(tagPattern)) {
    const index = match.index ?? cursor;
    output += escapeHtml(content.slice(cursor, index));

    const token = match[0];
    const tag = token.match(/^<\s*(\/?)\s*([a-z0-9]+)(?:\s+[^>]*)?\s*\/?\s*>$/i);
    if (tag) {
      const closing = tag[1] === "/";
      const name = tag[2].toLowerCase();
      if (ALLOWED_TAGS.has(name)) {
        if (closing) {
          output += name === "br" || name === "img" ? "" : `</${name}>`;
        } else if (name === "a") {
          const href = getSafeUrl(getAttribute(token, "href"));
          output += href
            ? `<a href="${escapeAttribute(href)}" target="_blank" rel="noopener noreferrer">`
            : "<a>";
        } else if (name === "img") {
          const src = getSafeUrl(getAttribute(token, "src"), true);
          const alt = getAttribute(token, "alt")?.slice(0, 240) ?? "";
          if (src) {
            output += `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}">`;
          }
        } else {
          output += `<${name}>`;
        }
      }
    }

    cursor = index + token.length;
  }

  return output + escapeHtml(content.slice(cursor));
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function sanitizeCreatorBlogPost(post: BlogPostInput): BlogPostInput {
  return {
    ...post,
    title: post.title.trim(),
    excerpt: post.excerpt.trim(),
    body: sanitizeBlogHtml(post.body),
    topic: post.topic.trim(),
    tags: Array.from(
      new Set(post.tags.map((tag) => tag.trim()).filter(Boolean)),
    ),
    // No author given: credit the platform owner from site.config.ts.
    author: post.author.trim() || site.owner,
    readingTime: post.readingTime.trim(),
    coverImage: getSafeUrl(post.coverImage, true),
  };
}

export function validateCreatorBlogPost(post: BlogPostInput): string[] {
  const errors: string[] = [];

  if (post.status === "published") {
    if (!post.title) errors.push(m("blog.titleRequired"));
    if (!post.excerpt) errors.push(m("blog.excerptRequired"));
    if (!post.topic) errors.push(m("blog.topicRequired"));
    if (!post.author) errors.push(m("blog.authorRequired"));
    if (!post.readingTime) errors.push(m("blog.readingTimeRequired"));
    if (!stripHtml(post.body)) errors.push(m("blog.bodyRequired"));
  }

  if (post.tags.some((tag) => !tag.trim())) {
    errors.push(m("blog.emptyTag"));
  }
  if (post.coverImage && !getSafeUrl(post.coverImage, true)) {
    errors.push(m("blog.invalidCoverImage"));
  }

  return errors;
}