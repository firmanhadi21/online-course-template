import type { Shape } from "../shape";
import type { blog as Id } from "../id/blog";

/** English strings for the "blog" area. Same keys as ../id/blog.ts (TypeScript checks this). */
export const blog: Shape<typeof Id> = {
  loading: "Loading articles",
  loadError: "Articles could not be loaded",
  loadErrorBody: "Please try again in a moment.",
  retry: "Try again",
  eyebrow: "{site} notes",
  title: "Short tutorials and practical notes.",
  subtitle: "Practical reading to grow your skills, from step-by-step tutorials to notes from the courses.",
  filterHeading: "Find something to read",
  searchLabel: "Search articles",
  searchPlaceholder: "Search titles or summaries...",
  searchAria: "Search article titles or summaries",
  topic: "Topic",
  allTopics: "All topics",
  tag: "Tag",
  allTags: "All tags",
  clearFilters: "Clear filters",
  noMatch: "No matching articles yet",
  noMatchBody: "Try a different keyword, topic or tag.",
  empty: "Articles are on their way",
  emptyBody: "Check back soon for new tutorials and notes.",
  readArticle: "Read article",
  publishedCount: "Articles published: {count}",
  backToBlog: "Back to the blog",
  keepReading: "Keep reading",
  relatedTitle: "You might also like",
  seeAll: "See all",
};
