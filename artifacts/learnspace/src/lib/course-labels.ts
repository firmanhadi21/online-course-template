import { t, type MessageKey } from "@/i18n";

const courseTypeLabels: Record<string, MessageKey> = {
  course: "catalog.type.course",
  guide: "catalog.type.guide",
  pipeline: "catalog.type.pipeline",
  notes: "catalog.type.notes",
  "research-note": "catalog.type.researchNote",
  hub: "catalog.type.hub",
};

const difficultyLabels: Record<string, MessageKey> = {
  beginner: "catalog.difficulty.beginner",
  intermediate: "catalog.difficulty.intermediate",
  advanced: "catalog.difficulty.advanced",
  "all-levels": "catalog.difficulty.allLevels",
};

export const courseTypeValues = Object.keys(courseTypeLabels);
export const difficultyValues = Object.keys(difficultyLabels);

export function normalizeCourseType(value: string | undefined): string {
  const normalized = value?.toLowerCase() ?? "";
  return courseTypeValues.includes(normalized) ? normalized : "course";
}

export function normalizeDifficulty(value: string | undefined): string {
  const normalized = value?.toLowerCase() ?? "";
  return difficultyValues.includes(normalized) ? normalized : "beginner";
}

export function getCourseTypeLabel(value: string): string {
  const key = courseTypeLabels[value.toLowerCase()];
  return key ? t(key) : value;
}

export function getDifficultyLabel(value: string): string {
  const key = difficultyLabels[value.toLowerCase()];
  return key ? t(key) : value;
}
