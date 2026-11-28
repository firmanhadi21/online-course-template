import { describe, expect, it } from "vitest";
import { getCourseCardHref, getCoursePreviewHref } from "./course-card";

describe("getCourseCardHref", () => {
  it("selalu mengarahkan pengunjung anonim ke ringkasan publik", () => {
    expect(getCourseCardHref("spatial-sql", "joins", false)).toBe(
      "/course/spatial-sql",
    );
  });

  it("memungkinkan pelajar yang telah masuk melanjutkan materi terakhir", () => {
    expect(getCourseCardHref("spatial-sql", "joins", true)).toBe(
      "/course/spatial-sql/lesson/joins",
    );
  });

  it("mengarahkan pelajar tanpa progres ke halaman ringkasan", () => {
    expect(getCourseCardHref("spatial-sql", undefined, true)).toBe(
      "/course/spatial-sql",
    );
  });
});

describe("getCoursePreviewHref", () => {
  it("opens the free preview section on the course page", () => {
    expect(getCoursePreviewHref("spatial-sql")).toBe(
      "/course/spatial-sql?preview=1#free-course-preview",
    );
  });
});