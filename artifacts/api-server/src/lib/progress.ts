import type { LearnerProgress, QuizResult } from "@workspace/api-zod";

export function emptyProgress(): LearnerProgress {
  return {
    completedLessons: {},
    lessonUpdatedAt: {},
    lastLesson: {},
    lastLessonUpdatedAt: {},
    quizResults: {},
  };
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

  const incomingIsLatest = isIncomingNewer(
    incoming.lastAttemptAt,
    current.lastAttemptAt,
  );
  const latest = incomingIsLatest ? incoming : current;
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
  current: LearnerProgress,
  incoming: LearnerProgress,
): LearnerProgress {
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