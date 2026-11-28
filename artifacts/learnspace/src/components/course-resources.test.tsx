import { render, screen, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CourseResources } from "./course-resources";

const mocks = vi.hoisted(() => ({
  userId: "learner-1" as string | null,
  result: { data: [] as Record<string, unknown>[], isLoading: false, isError: false, refetch: vi.fn() },
  query: vi.fn(),
}));
vi.mock("@clerk/react", () => ({ useAuth: () => ({ isLoaded: true, userId: mocks.userId }) }));
vi.mock("@workspace/api-client-react", () => ({
  getListCourseResourcesQueryKey: (slug: string) => ["/api/courses", slug, "resources"],
  useListCourseResources: (slug: string, options: unknown) => {
    mocks.query(slug, options);
    return mocks.result;
  },
}));

beforeEach(() => {
  mocks.userId = "learner-1";
  mocks.result.data = [
    { id: 1, kind: "link", title: "Dataset latihan", externalUrl: "https://example.org/data", description: "Bahan praktik" },
    { id: 2, kind: "file", title: "Arsip latihan", fileName: "latihan.zip", sizeBytes: 1024, downloadUrl: "/api/courses/example/resources/2/download" },
  ];
  mocks.result.isLoading = false;
  mocks.result.isError = false;
  vi.clearAllMocks();
});

describe("course materials during learning", () => {
  it("shows external datasets and uploaded files for a started course", () => {
    render(<CourseResources courseSlug="started-course" enabled />);
    expect(screen.getByRole("heading", { name: "Data & berkas kursus" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buka data" })).toHaveAttribute("href", "https://example.org/data");
    expect(screen.getByRole("link", { name: "Buka data" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "Unduh" })).toHaveAttribute("download", "latihan.zip");
    expect(mocks.query).toHaveBeenCalledWith("started-course", {
      query: { enabled: true, queryKey: ["/api/courses", "started-course", "resources", "learner-1"] },
    });
  });

  it("uses the current course when navigating between lessons and courses", () => {
    const view = render(<CourseResources courseSlug="course-one" enabled />);
    view.rerender(<CourseResources courseSlug="course-two" enabled />);
    expect(mocks.query).toHaveBeenLastCalledWith("course-two", expect.objectContaining({
      query: expect.objectContaining({ queryKey: ["/api/courses", "course-two", "resources", "learner-1"] }),
    }));
    expect(screen.getByRole("link", { name: "Buka data" })).toBeInTheDocument();
  });

  it("does not expose cached resources to anonymous or locked users", () => {
    const view = render(<CourseResources courseSlug="locked" enabled={false} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    mocks.userId = null;
    view.rerender(<CourseResources courseSlug="locked" enabled />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(mocks.query).toHaveBeenLastCalledWith("locked", expect.objectContaining({
      query: expect.objectContaining({ enabled: false }),
    }));
  });

  it("shows loading and retry states and hides an empty materials list", () => {
    mocks.result.isLoading = true;
    const view = render(<CourseResources courseSlug="course" enabled />);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat data");
    mocks.result.isLoading = false;
    mocks.result.isError = true;
    view.rerender(<CourseResources courseSlug="course" enabled />);
    fireEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(mocks.result.refetch).toHaveBeenCalledOnce();
    mocks.result.isError = false;
    mocks.result.data = [];
    view.rerender(<CourseResources courseSlug="course" enabled />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });
});
