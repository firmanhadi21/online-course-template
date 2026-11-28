import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CourseSummary } from "@workspace/api-client-react";
import { CourseCard } from "./course-card";

type MockLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  children?: ReactNode;
};

vi.mock("wouter", async () => {
  const { createElement, forwardRef } = await import("react");
  return {
    Link: forwardRef<HTMLAnchorElement, MockLinkProps>(
      ({ href, ...props }, ref) => createElement("a", { ...props, href, ref }),
    ),
  };
});

vi.mock("@clerk/react", () => ({
  useAuth: () => ({ isLoaded: true, userId: null }),
}));

vi.mock("@/hooks/use-progress", () => ({
  useProgress: () => ({
    getCourseProgress: () => ({
      completed: 0,
      percentage: 0,
      isComplete: false,
    }),
    getLastLesson: () => undefined,
  }),
}));

function makeCourse(accessLevel: "free" | "exclusive"): CourseSummary {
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
    accent: "bg-blue-500",
    accessLevel,
    hasAccess: false,
    isLocked: accessLevel === "exclusive",
  };
}

describe("free course preview action", () => {
  it("links free course cards directly to the introductory preview", () => {
    render(<CourseCard course={makeCourse("free")} />);

    expect(screen.getByTestId("link-preview-course-sample-course")).toHaveAttribute(
      "href",
      "/course/sample-course?preview=1#free-course-preview",
    );
    expect(
      screen.getByRole("link", { name: "Lihat pratinjau gratis" }),
    ).toBeInTheDocument();
  });

  it("does not offer the public preview on exclusive course cards", () => {
    render(<CourseCard course={makeCourse("exclusive")} />);

    expect(
      screen.queryByRole("link", { name: "Lihat pratinjau gratis" }),
    ).not.toBeInTheDocument();
  });
});