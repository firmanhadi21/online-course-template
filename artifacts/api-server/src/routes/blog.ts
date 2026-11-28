import {
  CreateCreatorBlogPostBody,
  CreateCreatorBlogPostResponse,
  DeleteCreatorBlogPostParams,
  GetBlogPostParams,
  GetBlogPostResponse,
  ListBlogPostsQueryParams,
  GetCreatorBlogPostParams,
  GetCreatorBlogPostResponse,
  ListBlogPostsResponse,
  ListCreatorBlogPostsResponse,
  UpdateCreatorBlogPostBody,
  UpdateCreatorBlogPostParams,
  UpdateCreatorBlogPostResponse,
} from "@workspace/api-zod";
import { blogPostsTable, db } from "@workspace/db";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";

import { formatValidationError } from "../lib/api-errors";
import {
  sanitizeCreatorBlogPost,
  validateCreatorBlogPost,
} from "../lib/blog-posts";
import {
  requireAuth,
  requireContentAdmin,
} from "../middlewares/clerkAuthMiddleware";
import { m } from "../lib/i18n";

const router: IRouter = Router();

function toPublicBlogPost(post: typeof blogPostsTable.$inferSelect) {
  if (!post.publishedAt) {
    throw new Error("Published blog post is missing a publication timestamp");
  }
  return {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    body: post.body,
    topic: post.topic,
    tags: post.tags,
    author: post.author,
    readingTime: post.readingTime,
    coverImage: post.coverImage,
    publishedAt: post.publishedAt.toISOString(),
  };
}

function toPublicBlogSummary(post: typeof blogPostsTable.$inferSelect) {
  const { body, ...article } = toPublicBlogPost(post);
  return article;
}

function toCreatorBlogPost(post: typeof blogPostsTable.$inferSelect) {
  return {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    body: post.body,
    topic: post.topic,
    tags: post.tags,
    author: post.author,
    readingTime: post.readingTime,
    coverImage: post.coverImage,
    status: post.status as "draft" | "published",
    publishedAt: post.publishedAt?.toISOString() ?? null,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  };
}

function toBlogValues(
  data: ReturnType<typeof sanitizeCreatorBlogPost>,
  existingPublishedAt?: Date | null,
) {
  const isPublished = data.status === "published";
  return {
    slug: data.slug,
    title: data.title,
    excerpt: data.excerpt,
    body: data.body,
    topic: data.topic,
    tags: data.tags,
    author: data.author,
    readingTime: data.readingTime,
    coverImage: data.coverImage,
    status: data.status,
    publishedAt: isPublished ? existingPublishedAt ?? new Date() : null,
    updatedAt: new Date(),
  };
}

function publishedBlogWhere(filters: { q?: string; topic?: string; tag?: string }) {
  const conditions = [eq(blogPostsTable.status, "published")];
  if (filters.q) {
    const searchText = filters.q.replace(/[\\%_]/g, "\\$&");
    conditions.push(
      or(
        ilike(blogPostsTable.title, `%${searchText}%`),
        ilike(blogPostsTable.excerpt, `%${searchText}%`),
      )!,
    );
  }
  if (filters.topic) conditions.push(eq(blogPostsTable.topic, filters.topic));
  if (filters.tag) {
    conditions.push(sql`${blogPostsTable.tags} @> ${JSON.stringify([filters.tag])}::jsonb`);
  }
  return and(...conditions);
}

router.get("/blog", async (req: Request, res: Response): Promise<void> => {
  const parsedFilters = ListBlogPostsQueryParams.safeParse(req.query);
  if (!parsedFilters.success) {
    res.status(400).json({
      error: formatValidationError(parsedFilters.error, m("subject.articleFilters")),
    });
    return;
  }
  const filters = {
    q: parsedFilters.data.q?.trim() || undefined,
    topic: parsedFilters.data.topic?.trim() || undefined,
    tag: parsedFilters.data.tag?.trim() || undefined,
  };
  const posts = await db
    .select()
    .from(blogPostsTable)
    .where(publishedBlogWhere(filters))
    .orderBy(desc(blogPostsTable.publishedAt), desc(blogPostsTable.updatedAt));

  res.set("Cache-Control", "public, max-age=60");
  res.json(ListBlogPostsResponse.parse(posts.map(toPublicBlogSummary)));
});

router.get("/blog/:slug/related", async (req: Request, res: Response): Promise<void> => {
  const params = GetBlogPostParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({
      error: formatValidationError(params.error, m("subject.articleParams")),
    });
    return;
  }

  const [post] = await db
    .select()
    .from(blogPostsTable)
    .where(
      and(
        eq(blogPostsTable.slug, params.data.slug),
        eq(blogPostsTable.status, "published"),
      ),
    )
    .limit(1);
  if (!post) {
    res.status(404).json({ error: m("blog.notFound") });
    return;
  }

  const related = await db
    .select()
    .from(blogPostsTable)
    .where(
      and(
        eq(blogPostsTable.status, "published"),
        sql`${blogPostsTable.slug} <> ${post.slug}`,
        post.tags.length > 0
          ? sql`(${blogPostsTable.topic} = ${post.topic} OR ${blogPostsTable.tags} ?| ARRAY[${sql.join(post.tags.map((tag) => sql`${tag}`), sql`, `)}])`
          : eq(blogPostsTable.topic, post.topic),
      ),
    )
    .orderBy(desc(blogPostsTable.publishedAt), desc(blogPostsTable.updatedAt))
    .limit(3);

  res.set("Cache-Control", "public, max-age=60");
  res.json(ListBlogPostsResponse.parse(related.map(toPublicBlogSummary)));
});

router.get("/blog/:slug", async (req: Request, res: Response): Promise<void> => {
  const params = GetBlogPostParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({
      error: formatValidationError(params.error, m("subject.articleParams")),
    });
    return;
  }

  const [post] = await db
    .select()
    .from(blogPostsTable)
    .where(
      and(
        eq(blogPostsTable.slug, params.data.slug),
        eq(blogPostsTable.status, "published"),
      ),
    )
    .limit(1);
  if (!post) {
    res.status(404).json({ error: m("blog.notFound") });
    return;
  }

  res.set("Cache-Control", "public, max-age=60");
  res.json(GetBlogPostResponse.parse(toPublicBlogPost(post)));
});

router.use("/creator/blog", requireAuth, requireContentAdmin);

router.get(
  "/creator/blog",
  async (_req: Request, res: Response): Promise<void> => {
    const posts = await db
      .select()
      .from(blogPostsTable)
      .orderBy(desc(blogPostsTable.updatedAt));
    res.json(ListCreatorBlogPostsResponse.parse(posts.map(toCreatorBlogPost)));
  },
);

router.post(
  "/creator/blog",
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreateCreatorBlogPostBody.safeParse(req.body);
    if (!parsed.success) {
      req.log.warn({ errors: parsed.error.message }, "Invalid blog post input");
      res.status(400).json({
        error: formatValidationError(parsed.error, m("subject.articleData")),
      });
      return;
    }
    const input = sanitizeCreatorBlogPost(parsed.data);
    const validationErrors = validateCreatorBlogPost(input);
    if (validationErrors.length > 0) {
      res.status(400).json({ error: validationErrors.join(". ") });
      return;
    }

    const [existing] = await db
      .select({ slug: blogPostsTable.slug })
      .from(blogPostsTable)
      .where(eq(blogPostsTable.slug, input.slug))
      .limit(1);
    if (existing) {
      res.status(409).json({ error: m("blog.slugTaken") });
      return;
    }

    const [post] = await db
      .insert(blogPostsTable)
      .values({ id: crypto.randomUUID(), ...toBlogValues(input) })
      .returning();
    res.status(201).json(CreateCreatorBlogPostResponse.parse(toCreatorBlogPost(post)));
  },
);

router.get(
  "/creator/blog/:slug",
  async (req: Request, res: Response): Promise<void> => {
    const params = GetCreatorBlogPostParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.articleParams")),
      });
      return;
    }
    const [post] = await db
      .select()
      .from(blogPostsTable)
      .where(eq(blogPostsTable.slug, params.data.slug))
      .limit(1);
    if (!post) {
      res.status(404).json({ error: m("blog.notFound") });
      return;
    }
    res.json(GetCreatorBlogPostResponse.parse(toCreatorBlogPost(post)));
  },
);

router.put(
  "/creator/blog/:slug",
  async (req: Request, res: Response): Promise<void> => {
    const params = UpdateCreatorBlogPostParams.safeParse(req.params);
    const parsed = UpdateCreatorBlogPostBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.articleParams")),
      });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({
        error: formatValidationError(parsed.error, m("subject.articleData")),
      });
      return;
    }
    const input = sanitizeCreatorBlogPost(parsed.data);
    const validationErrors = validateCreatorBlogPost(input);
    if (validationErrors.length > 0) {
      res.status(400).json({ error: validationErrors.join(". ") });
      return;
    }

    const [existing] = await db
      .select()
      .from(blogPostsTable)
      .where(eq(blogPostsTable.slug, params.data.slug))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: m("blog.notFound") });
      return;
    }
    if (input.slug !== params.data.slug) {
      const [slugOwner] = await db
        .select({ slug: blogPostsTable.slug })
        .from(blogPostsTable)
        .where(eq(blogPostsTable.slug, input.slug))
        .limit(1);
      if (slugOwner) {
        res.status(409).json({ error: m("blog.slugTaken") });
        return;
      }
    }

    const [post] = await db
      .update(blogPostsTable)
      .set(toBlogValues(input, existing.publishedAt))
      .where(eq(blogPostsTable.slug, params.data.slug))
      .returning();
    res.json(UpdateCreatorBlogPostResponse.parse(toCreatorBlogPost(post)));
  },
);

router.delete(
  "/creator/blog/:slug",
  async (req: Request, res: Response): Promise<void> => {
    const params = DeleteCreatorBlogPostParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: formatValidationError(params.error, m("subject.articleParams")),
      });
      return;
    }
    const [deleted] = await db
      .delete(blogPostsTable)
      .where(eq(blogPostsTable.slug, params.data.slug))
      .returning({ slug: blogPostsTable.slug });
    if (!deleted) {
      res.status(404).json({ error: m("blog.notFound") });
      return;
    }
    res.status(204).end();
  },
);

export default router;