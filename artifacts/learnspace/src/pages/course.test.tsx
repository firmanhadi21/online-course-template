import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CourseOverview from "./course";

const mocks = vi.hoisted(() => ({
  course: undefined as Record<string, any> | undefined,
  previews: {} as Record<string, Record<string, any>>,
  requestedPreviewSlug: "",
  previewEnabled: false,
  isSignedIn: false,
}));

vi.mock("wouter", () => ({
  useParams: () => ({ courseSlug: "sample-course" }),
  Link: ({
    href,
    children,
  }: {
    href: string;
    children: ReactNode;
  }) => <a href={href}>{children}</a>,
}));

vi.mock("@clerk/react", () => ({
  useAuth: () => ({
    isLoaded: true,
    userId: mocks.isSignedIn ? "learner-1" : null,
  }),
}));

vi.mock("@workspace/api-client-react", () => ({
  useListCourseResources: () => ({ data: [], isLoading: false, isError: false }),
  getListCourseResourcesQueryKey: (slug: string) => ["/api/courses", slug, "resources"],
  getGetCourseLessonPreviewQueryKey: (slug: string, lessonSlug: string) => [
    "/api/courses",
    slug,
    lessonSlug,
    "preview",
  ],
  useGetCourse: () => ({
    data: mocks.course,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useGetCourseLessonPreview: (_courseSlug: string, lessonSlug: string, options: { query: { enabled: boolean } }) => {
    mocks.requestedPreviewSlug = lessonSlug;
    mocks.previewEnabled = options.query.enabled;
    return {
      data: mocks.previews[lessonSlug],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
}));

vi.mock("@/hooks/use-progress", () => ({
  useProgress: () => ({
    getCourseProgress: () => ({
      lessonPercentage: 0,
      completed: 0,
      passedQuizCount: 0,
      percentage: 0,
      isComplete: false,
      completedList: [],
    }),
    getLastLesson: () => undefined,
    getQuizResult: () => undefined,
  }),
}));

vi.mock("@/components/navbar", () => ({ Navbar: () => null }));
vi.mock("@/components/footer", () => ({ Footer: () => null }));
vi.mock("@/components/learning-pass", () => ({
  LearningPassCheckoutButton: ({ label }: { label: string }) => (
    <button>{label}</button>
  ),
}));

function makeCourse(
  accessLevel: "free" | "exclusive",
  isLocked: boolean,
  hasAccess: boolean,
) {
  return {
    slug: "sample-course",
    title: "Sample course",
    shortDescription: "A course summary",
    description: "",
    type: "course",
    topic: "Learning",
    language: "Bahasa Indonesia",
    difficulty: "beginner",
    estimatedTime: "10 menit",
    outcomes: [],
    featured: false,
    accent: "blue",
    accessLevel,
    hasAccess,
    isLocked,
    contentState: hasAccess ? "full" : "public",
    modules: [
      {
        id: "module-one",
        title: "Module one",
        previewLessonSlug: "first-lesson",
        lessons: [
          {
            slug: "first-lesson",
            title: "First lesson",
            duration: "10 menit",
            summary: "The first lesson",
          },
          {
            slug: "unselected-lesson",
            title: "Unselected lesson",
            duration: "8 menit",
            summary: "Learn after signing in",
          },
        ],
      },
      {
        id: "module-two",
        title: "Module two",
        previewLessonSlug: "later-lesson",
        lessons: [
          {
            slug: "later-lesson",
            title: "Later lesson",
            duration: "12 menit",
            summary: "The later lesson",
          },
        ],
      },
    ],
  };
}

describe("course access messaging", () => {
  beforeEach(() => {
    mocks.isSignedIn = false;
    window.history.replaceState({}, "", "/course/sample-course");
    mocks.previews = {
      "first-lesson": {
        courseSlug: "sample-course",
        lesson: {
          slug: "first-lesson",
          title: "First lesson",
          duration: "10 menit",
          summary: "The first lesson",
          content: "<p>Preview lesson content</p>",
        },
      },
      "later-lesson": {
        courseSlug: "sample-course",
        lesson: {
          slug: "later-lesson",
          title: "Later lesson",
          duration: "12 menit",
          summary: "The later lesson",
          content: "<p>Later preview content</p>",
          youtubeUrl: "https://youtu.be/aqz-KE-bpKQ",
        },
      },
    };
  });

  it("asks signed-out visitors to sign in for a free course, not buy a Learning Pass", () => {
    // The anonymous API projection is syllabus-only, so its isLocked flag is true.
    mocks.course = makeCourse("free", true, false);

    render(<CourseOverview />);

    expect(
      screen.getByRole("link", { name: "Masuk untuk memulai" }),
    ).toHaveAttribute(
      "href",
      "/sign-in?returnTo=%2Fcourse%2Fsample-course%2Flesson%2Ffirst-lesson",
    );
    expect(
      screen.queryByText(/Learning Pass diperlukan untuk mengakses materi kursus/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Learning Pass/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps the Learning Pass requirement visible for a locked exclusive course", () => {
    mocks.course = makeCourse("exclusive", true, false);

    render(<CourseOverview />);

    expect(
      screen.getByText("Learning Pass diperlukan untuk mengakses materi kursus"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Masuk untuk memulai" }),
    ).toBeInTheDocument();
  });

  it("lets a signed-in learner start a free course without a pass", () => {
    mocks.isSignedIn = true;
    mocks.course = makeCourse("free", false, true);

    render(<CourseOverview />);

    const startLink = screen.getByRole("link", { name: "Mulai Kursus" });
    expect(startLink).toHaveAttribute(
      "href",
      "/course/sample-course/lesson/first-lesson",
    );
    expect(
      screen.queryByRole("button", { name: /Learning Pass/ }),
    ).not.toBeInTheDocument();
  });

  it("opens the first free lesson preview and invites visitors to sign in to save progress", async () => {
    mocks.course = makeCourse("free", true, false);
    render(<CourseOverview />);

    const previewButton = screen.getByRole("button", {
      name: "Lihat pratinjau gratis",
    });
    expect(previewButton).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(previewButton);

    expect(await screen.findByText("Preview lesson content")).toBeInTheDocument();
    expect(
      screen.getByText("Masuk untuk melanjutkan belajar dan menyimpan progres Anda."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Masuk untuk melanjutkan" }),
    ).toHaveAttribute(
      "href",
      "/sign-in?returnTo=%2Fcourse%2Fsample-course%2Flesson%2Ffirst-lesson",
    );
  });

  it("opens the free lesson preview when arriving from the course catalog", async () => {
    window.history.replaceState(
      {},
      "",
      "/course/sample-course?preview=1#free-course-preview",
    );
    mocks.course = makeCourse("free", true, false);

    render(<CourseOverview />);

    expect(
      screen.getByRole("button", { name: "Tutup pratinjau" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText("Preview lesson content")).toBeInTheDocument();
  });

  it("lets visitors select a lesson from another module, including its video", () => {
    mocks.course = makeCourse("free", true, false);
    render(<CourseOverview />);

    fireEvent.click(screen.getByRole("button", { name: "Lihat pratinjau: Later lesson" }));

    expect(mocks.requestedPreviewSlug).toBe("later-lesson");
    expect(screen.getByText("Later preview content")).toBeInTheDocument();
    expect(screen.getByTitle("Video tutorial Later lesson")).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ",
    );
    expect(screen.getByRole("link", { name: "Masuk untuk melanjutkan" })).toHaveAttribute(
      "href",
      "/sign-in?returnTo=%2Fcourse%2Fsample-course%2Flesson%2Flater-lesson",
    );
  });

  it("opens the matching preview from a free course syllabus entry", () => {
    mocks.course = makeCourse("free", true, false);
    render(<CourseOverview />);

    fireEvent.click(screen.getByRole("button", { name: "Pratinjau pelajaran: Later lesson" }));
    expect(mocks.requestedPreviewSlug).toBe("later-lesson");
    expect(screen.getByText("Later preview content")).toBeInTheDocument();
  });

  it("shows only one preview per module and does not open an unselected lesson", () => {
    mocks.course = makeCourse("free", true, false);
    render(<CourseOverview />);

    expect(screen.getAllByRole("button", { name: /^Lihat pratinjau:/ })).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Lihat pratinjau: Unselected lesson" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Pratinjau pelajaran: Unselected lesson" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Unselected lesson/ })).toHaveAttribute(
      "href",
      "/course/sample-course/lesson/unselected-lesson",
    );
  });

  it("ignores a direct preview link to an unselected lesson", () => {
    window.history.replaceState({}, "", "/course/sample-course?preview=unselected-lesson");
    mocks.course = makeCourse("free", true, false);
    render(<CourseOverview />);

    expect(mocks.requestedPreviewSlug).toBe("first-lesson");
    expect(screen.getByText("Preview lesson content")).toBeInTheDocument();
  });

  it("previews one lesson per module of a locked exclusive course without unlocking the rest", () => {
    mocks.course = makeCourse("exclusive", true, false);
    render(<CourseOverview />);

    expect(screen.getByRole("button", { name: "Lihat pratinjau gratis" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Pratinjau pelajaran:/ })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Pratinjau pelajaran: Unselected lesson" })).not.toBeInTheDocument();
    expect(screen.getByText(/Buka seluruh kursus dengan Learning Pass/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pratinjau pelajaran: Later lesson" }));
    expect(mocks.previewEnabled).toBe(true);
    expect(mocks.requestedPreviewSlug).toBe("later-lesson");
  });

  it("allows a signed-in learner without a pass to view an exclusive preview", () => {
    mocks.isSignedIn = true;
    mocks.course = makeCourse("exclusive", true, false);
    render(<CourseOverview />);
    fireEvent.click(screen.getByRole("button", { name: "Lihat pratinjau gratis" }));
    expect(mocks.previewEnabled).toBe(true);
    expect(screen.getByText("Preview lesson content")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Masuk untuk melanjutkan/ })).not.toBeInTheDocument();
  });
});