import { describe, expect, it } from "vitest";
import {
  getCourseTypeLabel,
  getDifficultyLabel,
  normalizeCourseType,
  normalizeDifficulty,
} from "./course-labels";

describe("label kursus Indonesia", () => {
  it.each([
    ["course", "Kursus"],
    ["guide", "Panduan"],
    ["pipeline", "Alur pemrosesan"],
    ["notes", "Catatan"],
    ["research-note", "Catatan riset"],
    ["hub", "Pusat tutorial"],
  ])("menampilkan jenis %s tanpa mengubah kode tersimpan", (value, label) => {
    expect(normalizeCourseType(value)).toBe(value);
    expect(getCourseTypeLabel(value)).toBe(label);
  });

  it.each([
    ["beginner", "Pemula"],
    ["intermediate", "Menengah"],
    ["advanced", "Lanjutan"],
    ["all-levels", "Semua tingkat"],
  ])("menampilkan tingkat %s tanpa mengubah kode tersimpan", (value, label) => {
    expect(normalizeDifficulty(value)).toBe(value);
    expect(getDifficultyLabel(value)).toBe(label);
  });
});