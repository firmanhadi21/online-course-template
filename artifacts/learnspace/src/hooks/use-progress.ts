import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  mergeLearnerProgress,
  type LearnerProgress,
  type QuizResult as ApiQuizResult,
} from "@workspace/api-client-react";
import { useAuth, useClerk, useUser } from "@clerk/react";

export type ProgressState = LearnerProgress;
export type QuizResult = ApiQuizResult;
export type ProgressSyncStatus = "local" | "syncing" | "synced" | "offline";
type ClerkUser = ReturnType<typeof useUser>["user"];

const LEGACY_STORAGE_KEY = "course-progress";

function emptyProgress(): ProgressState {
  return {
    completedLessons: {},
    lessonUpdatedAt: {},
    lastLesson: {},
    lastLessonUpdatedAt: {},
    quizResults: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function nestedStringRecord(
  value: unknown,
): Record<string, Record<string, string>> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [key, stringRecord(nested)]),
  );
}

function completedLessonRecord(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([courseSlug, lessons]) => [
      courseSlug,
      Array.isArray(lessons)
        ? lessons.filter((lesson): lesson is string => typeof lesson === "string")
        : [],
    ]),
  );
}

function numberOr(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeQuizResults(
  value: unknown,
): ProgressState["quizResults"] {
  if (!isRecord(value)) return {};
  const quizResults: ProgressState["quizResults"] = {};

  for (const [courseSlug, courseValue] of Object.entries(value)) {
    if (!isRecord(courseValue)) continue;
    const courseResults: Record<string, QuizResult> = {};

    for (const [moduleId, resultValue] of Object.entries(courseValue)) {
      if (!isRecord(resultValue)) continue;
      const score = numberOr(resultValue.score, 0);
      const total = numberOr(resultValue.total, 0);
      const passed = Boolean(resultValue.passed);
      const attempts = Math.max(0, numberOr(resultValue.attempts, 0));
      const existingAttemptIds = Array.isArray(resultValue.attemptIds)
        ? resultValue.attemptIds.filter(
            (attemptId): attemptId is string => typeof attemptId === "string",
          )
        : [];
      const attemptIds =
        existingAttemptIds.length > 0
          ? existingAttemptIds
          : Array.from(
              { length: attempts },
              (_, index) => `legacy:${courseSlug}:${moduleId}:${index + 1}`,
            );

      courseResults[moduleId] = {
        score,
        total,
        passed,
        latestPassed:
          typeof resultValue.latestPassed === "boolean"
            ? resultValue.latestPassed
            : passed,
        bestScore: Math.max(
          score,
          numberOr(resultValue.bestScore, score),
        ),
        attempts,
        attemptIds,
        lastAttemptAt:
          typeof resultValue.lastAttemptAt === "string"
            ? resultValue.lastAttemptAt
            : new Date(0).toISOString(),
      };
    }

    if (Object.keys(courseResults).length > 0) {
      quizResults[courseSlug] = courseResults;
    }
  }

  return quizResults;
}

function normalizeProgress(value: unknown): ProgressState {
  if (!isRecord(value)) return emptyProgress();
  return {
    completedLessons: completedLessonRecord(value.completedLessons),
    lessonUpdatedAt: nestedStringRecord(value.lessonUpdatedAt),
    lastLesson: stringRecord(value.lastLesson),
    lastLessonUpdatedAt: stringRecord(value.lastLessonUpdatedAt),
    quizResults: normalizeQuizResults(value.quizResults),
  };
}

function loadProgress(storageKey: string): ProgressState {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored ? normalizeProgress(JSON.parse(stored)) : emptyProgress();
  } catch {
    return emptyProgress();
  }
}

function persistProgress(storageKey: string, progress: ProgressState) {
  localStorage.setItem(storageKey, JSON.stringify(progress));
}

function accountStorageKey(userId: string) {
  return `${LEGACY_STORAGE_KEY}:account:${userId}`;
}

function isIncomingNewer(incoming?: string, current?: string) {
  if (!incoming) return false;
  if (!current) return true;
  return incoming >= current;
}

function mergeQuizResult(
  current: QuizResult | undefined,
  incoming: QuizResult,
): QuizResult {
  if (!current) return incoming;
  const latest = isIncomingNewer(
    incoming.lastAttemptAt,
    current.lastAttemptAt,
  )
    ? incoming
    : current;
  const attemptIds = Array.from(
    new Set([...current.attemptIds, ...incoming.attemptIds]),
  );

  return {
    score: latest.score,
    total: latest.total,
    latestPassed: latest.latestPassed,
    lastAttemptAt: latest.lastAttemptAt,
    passed: current.passed || incoming.passed,
    bestScore: Math.max(current.bestScore, incoming.bestScore),
    attempts: Math.max(current.attempts, incoming.attempts, attemptIds.length),
    attemptIds,
  };
}

export function mergeProgress(
  current: ProgressState,
  incoming: ProgressState,
): ProgressState {
  const merged = emptyProgress();
  const courseSlugs = new Set([
    ...Object.keys(current.completedLessons),
    ...Object.keys(incoming.completedLessons),
    ...Object.keys(current.lessonUpdatedAt),
    ...Object.keys(incoming.lessonUpdatedAt),
  ]);

  for (const courseSlug of courseSlugs) {
    const currentCompleted = new Set(
      current.completedLessons[courseSlug] ?? [],
    );
    const incomingCompleted = new Set(
      incoming.completedLessons[courseSlug] ?? [],
    );
    const lessonSlugs = new Set([
      ...currentCompleted,
      ...incomingCompleted,
      ...Object.keys(current.lessonUpdatedAt[courseSlug] ?? {}),
      ...Object.keys(incoming.lessonUpdatedAt[courseSlug] ?? {}),
    ]);
    const completed: string[] = [];
    const updatedAt: Record<string, string> = {};

    for (const lessonSlug of lessonSlugs) {
      const currentAt = current.lessonUpdatedAt[courseSlug]?.[lessonSlug];
      const incomingAt = incoming.lessonUpdatedAt[courseSlug]?.[lessonSlug];
      const incomingWins = isIncomingNewer(incomingAt, currentAt);
      const isComplete = incomingWins
        ? incomingCompleted.has(lessonSlug)
        : currentAt
          ? currentCompleted.has(lessonSlug)
          : currentCompleted.has(lessonSlug) ||
            incomingCompleted.has(lessonSlug);

      if (isComplete) completed.push(lessonSlug);
      const latestAt = incomingWins ? incomingAt : currentAt;
      if (latestAt) updatedAt[lessonSlug] = latestAt;
    }

    if (completed.length > 0) merged.completedLessons[courseSlug] = completed;
    if (Object.keys(updatedAt).length > 0) {
      merged.lessonUpdatedAt[courseSlug] = updatedAt;
    }
  }

  const lastLessonCourses = new Set([
    ...Object.keys(current.lastLesson),
    ...Object.keys(incoming.lastLesson),
  ]);
  for (const courseSlug of lastLessonCourses) {
    const incomingWins = isIncomingNewer(
      incoming.lastLessonUpdatedAt[courseSlug],
      current.lastLessonUpdatedAt[courseSlug],
    );
    const lesson = incomingWins
      ? incoming.lastLesson[courseSlug]
      : current.lastLesson[courseSlug] ?? incoming.lastLesson[courseSlug];
    const updatedAt = incomingWins
      ? incoming.lastLessonUpdatedAt[courseSlug]
      : current.lastLessonUpdatedAt[courseSlug] ??
        incoming.lastLessonUpdatedAt[courseSlug];

    if (lesson) merged.lastLesson[courseSlug] = lesson;
    if (updatedAt) merged.lastLessonUpdatedAt[courseSlug] = updatedAt;
  }

  const quizCourses = new Set([
    ...Object.keys(current.quizResults),
    ...Object.keys(incoming.quizResults),
  ]);
  for (const courseSlug of quizCourses) {
    const moduleIds = new Set([
      ...Object.keys(current.quizResults[courseSlug] ?? {}),
      ...Object.keys(incoming.quizResults[courseSlug] ?? {}),
    ]);
    const results: Record<string, QuizResult> = {};
    for (const moduleId of moduleIds) {
      const currentResult = current.quizResults[courseSlug]?.[moduleId];
      const incomingResult = incoming.quizResults[courseSlug]?.[moduleId];
      if (incomingResult) {
        results[moduleId] = mergeQuizResult(currentResult, incomingResult);
      } else if (currentResult) {
        results[moduleId] = currentResult;
      }
    }
    if (Object.keys(results).length > 0) merged.quizResults[courseSlug] = results;
  }

  return merged;
}

type ProgressContextValue = {
  progress: ProgressState;
  markLessonComplete: (
    courseSlug: string,
    lessonSlug: string,
    completed?: boolean,
  ) => void;
  setLastLesson: (courseSlug: string, lessonSlug: string) => void;
  recordQuizResult: (
    courseSlug: string,
    moduleId: string,
    score: number,
    total: number,
    passingScore?: number,
  ) => void;
  getQuizResult: (
    courseSlug: string,
    moduleId: string,
  ) => QuizResult | undefined;
  getCourseProgress: (
    courseSlug: string,
    totalLessons: number,
    requiredQuizIds?: string[],
  ) => {
    completed: number;
    total: number;
    percentage: number;
    lessonPercentage: number;
    isComplete: boolean;
    completedList: string[];
    passedQuizCount: number;
    requiredQuizCount: number;
    passedQuizIds: string[];
  };
  getLastLesson: (courseSlug: string) => string | undefined;
  user: ClerkUser;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  syncStatus: ProgressSyncStatus;
  logout: () => void;
};

const ProgressContext = createContext<ProgressContextValue | null>(null);

export function ProgressProvider({ children }: { children: ReactNode }) {
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const { isLoaded: isUserLoaded, user } = useUser();
  const { signOut } = useClerk();
  const isAuthLoading = !isAuthLoaded || !isUserLoaded;
  const isAuthenticated = Boolean(isSignedIn && user);
  const logout = useCallback(() => {
    void signOut({
      redirectUrl: import.meta.env.BASE_URL.replace(/\/$/, "") || "/",
    });
  }, [signOut]);
  const [progress, setProgress] = useState<ProgressState>(() =>
    loadProgress(LEGACY_STORAGE_KEY),
  );
  const [syncStatus, setSyncStatus] =
    useState<ProgressSyncStatus>("local");
  const progressRef = useRef(progress);
  const storageKeyRef = useRef(LEGACY_STORAGE_KEY);
  const userIdRef = useRef<string | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());

  const commitProgress = useCallback(
    (nextProgress: ProgressState, storageKey = storageKeyRef.current) => {
      progressRef.current = nextProgress;
      persistProgress(storageKey, nextProgress);
      setProgress(nextProgress);
    },
    [],
  );

  const enqueueSync = useCallback(
    (snapshot: ProgressState, userId: string) => {
      setSyncStatus("syncing");
      syncQueueRef.current = syncQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const serverProgress = normalizeProgress(
            await mergeLearnerProgress(snapshot, {
              credentials: "include",
            }),
          );
          if (userIdRef.current !== userId) return;

          const reconciled = mergeProgress(
            serverProgress,
            progressRef.current,
          );
          commitProgress(reconciled, accountStorageKey(userId));
          setSyncStatus("synced");
        })
        .catch(() => {
          if (userIdRef.current === userId) setSyncStatus("offline");
        });
    },
    [commitProgress],
  );

  useEffect(() => {
    if (isAuthLoading) return;

    if (!user || !isAuthenticated) {
      userIdRef.current = null;
      storageKeyRef.current = LEGACY_STORAGE_KEY;
      commitProgress(loadProgress(LEGACY_STORAGE_KEY), LEGACY_STORAGE_KEY);
      setSyncStatus("local");
      return;
    }

    const userId = user.externalId ?? user.id;
    const storageKey = accountStorageKey(userId);
    const localProgress = mergeProgress(
      loadProgress(storageKey),
      loadProgress(LEGACY_STORAGE_KEY),
    );
    userIdRef.current = userId;
    storageKeyRef.current = storageKey;
    commitProgress(localProgress, storageKey);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    enqueueSync(localProgress, userId);
  }, [commitProgress, enqueueSync, isAuthLoading, isAuthenticated, user]);

  useEffect(() => {
    const reconcile = () => {
      const userId = userIdRef.current;
      if (userId) enqueueSync(progressRef.current, userId);
    };
    const reconcileWhenVisible = () => {
      if (document.visibilityState === "visible") reconcile();
    };

    window.addEventListener("online", reconcile);
    window.addEventListener("focus", reconcile);
    document.addEventListener("visibilitychange", reconcileWhenVisible);
    return () => {
      window.removeEventListener("online", reconcile);
      window.removeEventListener("focus", reconcile);
      document.removeEventListener("visibilitychange", reconcileWhenVisible);
    };
  }, [enqueueSync]);

  const updateProgress = useCallback(
    (updater: (current: ProgressState) => ProgressState) => {
      const nextProgress = updater(progressRef.current);
      commitProgress(nextProgress);
      const userId = userIdRef.current;
      if (userId) enqueueSync(nextProgress, userId);
    },
    [commitProgress, enqueueSync],
  );

  const markLessonComplete = useCallback(
    (
      courseSlug: string,
      lessonSlug: string,
      completed: boolean = true,
    ) => {
      const updatedAt = new Date().toISOString();
      updateProgress((current) => {
        const courseCompleted = current.completedLessons[courseSlug] ?? [];
        const nextCompleted = completed
          ? Array.from(new Set([...courseCompleted, lessonSlug]))
          : courseCompleted.filter((slug) => slug !== lessonSlug);
        return {
          ...current,
          completedLessons: {
            ...current.completedLessons,
            [courseSlug]: nextCompleted,
          },
          lessonUpdatedAt: {
            ...current.lessonUpdatedAt,
            [courseSlug]: {
              ...current.lessonUpdatedAt[courseSlug],
              [lessonSlug]: updatedAt,
            },
          },
        };
      });
    },
    [updateProgress],
  );

  const setLastLesson = useCallback(
    (courseSlug: string, lessonSlug: string) => {
      const updatedAt = new Date().toISOString();
      updateProgress((current) => ({
        ...current,
        lastLesson: {
          ...current.lastLesson,
          [courseSlug]: lessonSlug,
        },
        lastLessonUpdatedAt: {
          ...current.lastLessonUpdatedAt,
          [courseSlug]: updatedAt,
        },
      }));
    },
    [updateProgress],
  );

  const recordQuizResult = useCallback(
    (
      courseSlug: string,
      moduleId: string,
      score: number,
      total: number,
      passingScore: number = 70,
    ) => {
      const attemptedAt = new Date().toISOString();
      const attemptId =
        globalThis.crypto?.randomUUID?.() ??
        `${attemptedAt}:${Math.random().toString(36).slice(2)}`;

      updateProgress((current) => {
        const previous = current.quizResults[courseSlug]?.[moduleId];
        const latestPassed =
          total > 0 && (score / total) * 100 >= passingScore;
        const attemptIds = Array.from(
          new Set([...(previous?.attemptIds ?? []), attemptId]),
        );
        const result: QuizResult = {
          score,
          total,
          passed: Boolean(previous?.passed) || latestPassed,
          latestPassed,
          bestScore: Math.max(previous?.bestScore ?? previous?.score ?? 0, score),
          attempts: Math.max(
            (previous?.attempts ?? 0) + 1,
            attemptIds.length,
          ),
          attemptIds,
          lastAttemptAt: attemptedAt,
        };

        return {
          ...current,
          quizResults: {
            ...current.quizResults,
            [courseSlug]: {
              ...current.quizResults[courseSlug],
              [moduleId]: result,
            },
          },
        };
      });
    },
    [updateProgress],
  );

  const getQuizResult = useCallback(
    (courseSlug: string, moduleId: string) =>
      progress.quizResults[courseSlug]?.[moduleId],
    [progress.quizResults],
  );

  const getCourseProgress = useCallback(
    (
      courseSlug: string,
      totalLessons: number,
      requiredQuizIds: string[] = [],
    ) => {
      const completedList = progress.completedLessons[courseSlug] ?? [];
      const completedCount = completedList.length;
      const quizResults = progress.quizResults[courseSlug] ?? {};
      const passedQuizIds = requiredQuizIds.filter(
        (moduleId) => quizResults[moduleId]?.passed,
      );
      const requiredQuizCount = requiredQuizIds.length;
      const totalRequirements = totalLessons + requiredQuizCount;
      const completedRequirements =
        Math.min(completedCount, totalLessons) + passedQuizIds.length;

      return {
        completed: completedCount,
        total: totalLessons,
        percentage:
          totalRequirements === 0
            ? 0
            : Math.round((completedRequirements / totalRequirements) * 100),
        lessonPercentage:
          totalLessons === 0
            ? 0
            : Math.round(
                (Math.min(completedCount, totalLessons) / totalLessons) * 100,
              ),
        isComplete:
          totalRequirements > 0 &&
          completedCount >= totalLessons &&
          passedQuizIds.length >= requiredQuizCount,
        completedList,
        passedQuizCount: passedQuizIds.length,
        requiredQuizCount,
        passedQuizIds,
      };
    },
    [progress.completedLessons, progress.quizResults],
  );

  const getLastLesson = useCallback(
    (courseSlug: string) => progress.lastLesson[courseSlug],
    [progress.lastLesson],
  );

  const value = useMemo<ProgressContextValue>(
    () => ({
      progress,
      markLessonComplete,
      setLastLesson,
      recordQuizResult,
      getQuizResult,
      getCourseProgress,
      getLastLesson,
      user,
      isAuthenticated,
      isAuthLoading,
      syncStatus,
      logout,
    }),
    [
      getCourseProgress,
      getLastLesson,
      getQuizResult,
      markLessonComplete,
      progress,
      recordQuizResult,
      setLastLesson,
      syncStatus,
      user,
      isAuthenticated,
      isAuthLoading,
      logout,
    ],
  );

  return createElement(ProgressContext.Provider, { value }, children);
}

export function useProgress() {
  const context = useContext(ProgressContext);
  if (!context) {
    throw new Error("useProgress harus digunakan di dalam ProgressProvider");
  }
  return context;
}