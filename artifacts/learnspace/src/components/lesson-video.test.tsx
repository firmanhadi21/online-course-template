import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

import { LessonVideo } from "./lesson-video";

afterEach(() => vi.unstubAllGlobals());

describe("lesson video", () => {
  it("embeds a validated YouTube URL without checking for an MP4", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LessonVideo
        courseSlug="sample-course"
        lessonSlug="later-lesson"
        title="Later lesson"
        youtubeUrl="https://youtu.be/aqz-KE-bpKQ"
      />,
    );

    expect(screen.getByTitle("Video tutorial Later lesson")).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("plays the uploaded MP4 of any course when it is available", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LessonVideo
        courseSlug="sample-course"
        lessonSlug="first-lesson"
        title="First lesson"
        hideUnavailable
      />,
    );

    expect(await screen.findByLabelText("Video tutorial First lesson")).toHaveAttribute(
      "src",
      "/api/course-videos/sample-course/first-lesson",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/course-videos/sample-course/first-lesson",
      { method: "HEAD", credentials: "include" },
    );
  });

  it("renders nothing when the lesson has no MP4", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <LessonVideo
        courseSlug="sample-course"
        lessonSlug="text-only-lesson"
        title="Text only lesson"
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows a short note only when the check fails and unavailable videos are not hidden", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    render(
      <LessonVideo
        courseSlug="sample-course"
        lessonSlug="broken-lesson"
        title="Broken lesson"
      />,
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Video untuk pelajaran ini tidak dapat dimuat",
    );
  });
});
