import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ProgressProvider,
  useProgress,
  type ProgressState,
} from "@/hooks/use-progress";

type TestUser = {
  id: string;
  externalId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  profileImageUrl: null;
};

const mocks = vi.hoisted(() => ({
  mergeLearnerProgress: vi.fn(),
  authState: {
    user: null as TestUser | null,
    isLoaded: true,
    isSignedIn: false,
    signOut: vi.fn(),
  },
}));

vi.mock("@workspace/api-client-react", () => ({
  mergeLearnerProgress: mocks.mergeLearnerProgress,
}));

vi.mock("@clerk/react", () => ({
  useAuth: () => ({
    isLoaded: mocks.authState.isLoaded,
    isSignedIn: mocks.authState.isSignedIn,
  }),
  useUser: () => ({
    isLoaded: mocks.authState.isLoaded,
    user: mocks.authState.user,
  }),
  useClerk: () => ({
    signOut: mocks.authState.signOut,
  }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <ProgressProvider>{children}</ProgressProvider>
);

function makeUser(id: string): TestUser {
  return {
    id,
    externalId: null,
    email: `${id}@example.com`,
    firstName: id,
    lastName: "Learner",
    profileImageUrl: null,
  };
}

function emptyProgress(): ProgressState {
  return {
    completedLessons: {},
    lessonUpdatedAt: {},
    lastLesson: {},
    lastLessonUpdatedAt: {},
    quizResults: {},
  };
}

function accountStorageKey(userId: string) {
  return `course-progress:account:${userId}`;
}

describe("learner progress milestones", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.authState.user = null;
    mocks.authState.isSignedIn = false;
    mocks.mergeLearnerProgress.mockReset();
    mocks.mergeLearnerProgress.mockImplementation(
      async (progress: ProgressState) => progress,
    );
  });

  it("keeps course completion locked until every required assessment passes", () => {
    const { result } = renderHook(() => useProgress(), { wrapper });

    act(() => {
      result.current.markLessonComplete("course", "lesson-one");
      result.current.markLessonComplete("course", "lesson-two");
      result.current.recordQuizResult("course", "module-one", 2, 2, 70);
      result.current.recordQuizResult("course", "module-two", 1, 2, 70);
    });

    expect(
      result.current.getCourseProgress("course", 2, [
        "module-one",
        "module-two",
      ]),
    ).toMatchObject({
      completed: 2,
      passedQuizCount: 1,
      requiredQuizCount: 2,
      isComplete: false,
    });

    act(() => {
      result.current.recordQuizResult("course", "module-two", 2, 2, 70);
    });

    expect(
      result.current.getCourseProgress("course", 2, [
        "module-one",
        "module-two",
      ]),
    ).toMatchObject({
      passedQuizCount: 2,
      isComplete: true,
    });

    act(() => {
      result.current.recordQuizResult("course", "module-two", 0, 2, 70);
    });

    expect(result.current.getQuizResult("course", "module-two")).toMatchObject({
      score: 0,
      latestPassed: false,
      passed: true,
      bestScore: 2,
      attempts: 3,
    });
    expect(
      result.current.getCourseProgress("course", 2, [
        "module-one",
        "module-two",
      ]).isComplete,
    ).toBe(true);
  });

  it("persists the final lesson before navigation and restores the milestone after reload", () => {
    const firstRender = renderHook(() => useProgress(), { wrapper });

    act(() => {
      firstRender.result.current.markLessonComplete(
        "reload-course",
        "lesson-one",
      );
      firstRender.result.current.recordQuizResult(
        "reload-course",
        "required-module",
        1,
        1,
        70,
      );
    });

    act(() => {
      firstRender.result.current.markLessonComplete(
        "reload-course",
        "final-lesson",
      );
    });

    const persisted = JSON.parse(
      localStorage.getItem("course-progress") ?? "{}",
    );
    expect(persisted.completedLessons["reload-course"]).toEqual([
      "lesson-one",
      "final-lesson",
    ]);
    expect(
      firstRender.result.current.getCourseProgress("reload-course", 2, [
        "required-module",
      ]).isComplete,
    ).toBe(true);

    firstRender.unmount();

    const reloaded = renderHook(() => useProgress(), { wrapper });
    expect(
      reloaded.result.current.getCourseProgress("reload-course", 2, [
        "required-module",
      ]),
    ).toMatchObject({
      completed: 2,
      passedQuizCount: 1,
      isComplete: true,
    });
  });

  it("claims anonymous progress for the first account that signs in", async () => {
    const { result, rerender } = renderHook(() => useProgress(), { wrapper });

    act(() => {
      result.current.markLessonComplete("claimed-course", "first-lesson");
      result.current.recordQuizResult(
        "claimed-course",
        "required-assessment",
        8,
        10,
        70,
      );
    });

    expect(
      JSON.parse(localStorage.getItem("course-progress") ?? "{}"),
    ).toMatchObject({
      completedLessons: { "claimed-course": ["first-lesson"] },
    });

    mocks.authState.user = makeUser("learner-a");
    mocks.authState.isSignedIn = true;
    rerender();

    await waitFor(() => {
      expect(result.current.syncStatus).toBe("synced");
    });

    expect(localStorage.getItem("course-progress")).toBeNull();
    expect(
      JSON.parse(localStorage.getItem(accountStorageKey("learner-a")) ?? "{}"),
    ).toMatchObject({
      completedLessons: { "claimed-course": ["first-lesson"] },
      quizResults: {
        "claimed-course": {
          "required-assessment": {
            passed: true,
            bestScore: 8,
          },
        },
      },
    });
    expect(mocks.mergeLearnerProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        completedLessons: { "claimed-course": ["first-lesson"] },
      }),
      { credentials: "include" },
    );
  });

  it("keeps each account's local progress isolated when the learner switches accounts", async () => {
    mocks.authState.user = makeUser("learner-a");
    mocks.authState.isSignedIn = true;
    const { result, rerender } = renderHook(() => useProgress(), { wrapper });

    await waitFor(() => {
      expect(result.current.syncStatus).toBe("synced");
    });

    act(() => {
      result.current.markLessonComplete("account-a-course", "a-lesson");
      result.current.recordQuizResult(
        "account-a-course",
        "a-assessment",
        10,
        10,
      );
    });
    await waitFor(() => {
      expect(result.current.syncStatus).toBe("synced");
    });

    mocks.authState.user = makeUser("learner-b");
    rerender();

    await waitFor(() => {
      expect(result.current.user?.id).toBe("learner-b");
    });
    expect(result.current.progress).toEqual(emptyProgress());
    expect(
      result.current.getCourseProgress("account-a-course", 1, ["a-assessment"]),
    ).toMatchObject({
      completed: 0,
      passedQuizCount: 0,
      isComplete: false,
    });
    expect(
      JSON.parse(localStorage.getItem(accountStorageKey("learner-a")) ?? "{}"),
    ).toMatchObject({
      completedLessons: { "account-a-course": ["a-lesson"] },
    });

    act(() => {
      result.current.markLessonComplete("account-b-course", "b-lesson");
    });
    await waitFor(() => {
      expect(result.current.syncStatus).toBe("synced");
    });

    expect(
      JSON.parse(localStorage.getItem(accountStorageKey("learner-b")) ?? "{}"),
    ).toMatchObject({
      completedLessons: { "account-b-course": ["b-lesson"] },
    });
    expect(
      JSON.parse(localStorage.getItem(accountStorageKey("learner-b")) ?? "{}"),
    ).not.toHaveProperty("quizResults.account-a-course");
  });

  it("reconciles offline progress without lowering earned passes or best scores", async () => {
    mocks.authState.user = makeUser("learner-a");
    mocks.authState.isSignedIn = true;
    mocks.mergeLearnerProgress.mockRejectedValue(
      new Error("network unavailable"),
    );
    const { result } = renderHook(() => useProgress(), { wrapper });

    await waitFor(() => {
      expect(result.current.syncStatus).toBe("offline");
    });

    act(() => {
      result.current.recordQuizResult(
        "offline-course",
        "offline-assessment",
        8,
        10,
        70,
      );
    });
    await waitFor(() => {
      expect(result.current.syncStatus).toBe("offline");
    });

    mocks.mergeLearnerProgress.mockResolvedValue({
      ...emptyProgress(),
      quizResults: {
        "offline-course": {
          "offline-assessment": {
            score: 5,
            total: 10,
            passed: false,
            latestPassed: false,
            bestScore: 9,
            attempts: 1,
            attemptIds: ["older-attempt"],
            lastAttemptAt: "2020-01-01T00:00:00.000Z",
          },
        },
      },
    });
    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => {
      expect(result.current.syncStatus).toBe("synced");
    });

    expect(
      result.current.getQuizResult("offline-course", "offline-assessment"),
    ).toMatchObject({
      passed: true,
      bestScore: 9,
      score: 8,
      latestPassed: true,
    });
  });

  it("keeps progress recoverable locally when sync fails", async () => {
    mocks.authState.user = makeUser("learner-a");
    mocks.authState.isSignedIn = true;
    mocks.mergeLearnerProgress.mockRejectedValue(
      new Error("server unavailable"),
    );
    const firstRender = renderHook(() => useProgress(), { wrapper });

    await waitFor(() => {
      expect(firstRender.result.current.syncStatus).toBe("offline");
    });
    act(() => {
      firstRender.result.current.markLessonComplete(
        "recovery-course",
        "recoverable-lesson",
      );
      firstRender.result.current.recordQuizResult(
        "recovery-course",
        "recoverable-assessment",
        7,
        10,
        70,
      );
    });
    await waitFor(() => {
      expect(firstRender.result.current.syncStatus).toBe("offline");
    });
    firstRender.unmount();

    const reloaded = renderHook(() => useProgress(), { wrapper });
    await waitFor(() => {
      expect(
        reloaded.result.current.progress.completedLessons["recovery-course"],
      ).toEqual(["recoverable-lesson"]);
    });
    expect(
      reloaded.result.current.getQuizResult(
        "recovery-course",
        "recoverable-assessment",
      ),
    ).toMatchObject({
      score: 7,
      passed: true,
      bestScore: 7,
    });
    expect(localStorage.getItem(accountStorageKey("learner-a"))).not.toBeNull();
  });
});
