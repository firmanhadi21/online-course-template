import type { Shape } from "../shape";
import type { catalog as Id } from "../id/catalog";

/** English strings for the "catalog" area. Same keys as ../id/catalog.ts (TypeScript checks this). */
export const catalog: Shape<typeof Id> = {
  type: {
    course: "Course",
    guide: "Guide",
    pipeline: "Pipeline",
    notes: "Notes",
    researchNote: "Research note",
    hub: "Tutorial hub",
  },
  difficulty: {
    beginner: "Beginner",
    intermediate: "Intermediate",
    advanced: "Advanced",
    allLevels: "All levels",
  },
  loading: "Loading the catalogue",
  errorTitle: "Course catalogue unavailable",
  errorBody: "{site} could not load the course catalogue from the server. Please try again.",
  retry: "Try again",
  title: "Course Catalogue",
  intro: "Browse our courses, guides and open pipelines. Filter by interest or by your level of experience.",
  searchPlaceholder: "Search courses...",
  filter: "Filter",
  filterTopic: "Topic",
  filterType: "Type",
  filterDifficulty: "Difficulty",
  filterLanguage: "Language",
  clearAll: "Clear all",
  results: "{count} results",
  empty: "Nothing matches your filters.",
  resetFilters: "Reset filters",
  card: {
    exclusive: "Exclusive",
    free: "Free",
    percentDone: "{percent}% done",
    complete: "Completed",
    difficultyTitle: "Difficulty",
    timeTitle: "Estimated time",
    viewDetails: "View details",
    continue: "Continue",
    start: "Start",
    freePreview: "Watch a free preview",
  },
};
