import { useEffect, useState } from "react";
import { useParams, Link } from "wouter";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ContentLoading } from "@/components/content-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useProgress } from "@/hooks/use-progress";
import { ArrowLeft, Clock, BarChart, Globe, Play, CheckCircle2, Circle, Trophy, ClipboardCheck, RotateCcw, Lock, AlertCircle, Eye } from "lucide-react";
import NotFound from "@/pages/not-found";
import {
  getGetCourseLessonPreviewQueryKey,
  useGetCourse,
  useGetCourseLessonPreview,
} from "@workspace/api-client-react";
import { LearningPassCheckoutButton } from "@/components/learning-pass";
import { LessonVideo } from "@/components/lesson-video";
import { useAuth } from "@clerk/react";
import { getCourseTypeLabel, getDifficultyLabel } from "@/lib/course-labels";
import { LEARNING_PASS_PRICE_LABEL } from "@/lib/workshop-labels";
import { CourseResources } from "@/components/course-resources";
import { site } from "@workspace/site-config";
import { t } from "@/i18n";

export default function CourseOverview() {
  const { courseSlug } = useParams<{ courseSlug: string }>();
  const [isPreviewOpen, setIsPreviewOpen] = useState(
    () => new URLSearchParams(window.location.search).has("preview"),
  );
  const [selectedPreviewSlug, setSelectedPreviewSlug] = useState<string | null>(
    () => {
      const preview = new URLSearchParams(window.location.search).get("preview");
      return preview && preview !== "1" ? preview : null;
    },
  );
  const courseQuery = useGetCourse(courseSlug ?? "");
  const course = courseQuery.data;
  const { getCourseProgress, getLastLesson, getQuizResult } = useProgress();
  const { isLoaded: isAuthLoaded, userId } = useAuth();
  const isSignedIn = isAuthLoaded && Boolean(userId);
  const showPublicPreview = Boolean(
    course &&
    (course.accessLevel === "exclusive" ? course.isLocked : !isSignedIn),
  );
  const previewOptions = course?.modules.flatMap((module) => {
    const previewSlug =
      "previewLessonSlug" in module ? module.previewLessonSlug : undefined;
    const lesson = module.lessons.find((candidate) => candidate.slug === previewSlug);
    return lesson
      ? [{ moduleId: module.id, moduleTitle: module.title, lesson }]
      : [];
  }) ?? [];
  const hasFreeModules = Boolean(
    course?.accessLevel === "exclusive" && course.modules.some((module) => module.isFree),
  );
  const previewLessons = previewOptions.map(({ lesson }) => lesson);
  const activePreviewLesson =
    previewLessons.find((lesson) => lesson.slug === selectedPreviewSlug) ??
    previewLessons[0];
  const activePreviewSlug = activePreviewLesson?.slug ?? "";
  const previewQuery = useGetCourseLessonPreview(courseSlug ?? "", activePreviewSlug, {
    query: {
      queryKey: getGetCourseLessonPreviewQueryKey(courseSlug ?? "", activePreviewSlug),
      enabled:
        isPreviewOpen &&
        isAuthLoaded &&
        showPublicPreview &&
        Boolean(activePreviewSlug),
    },
  });

  const selectPreview = (slug: string) => {
    setSelectedPreviewSlug(slug);
    setIsPreviewOpen(true);
  };

  useEffect(() => {
    if (isAuthLoaded && showPublicPreview && isPreviewOpen) {
      document.getElementById("free-course-preview")?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [activePreviewSlug, isAuthLoaded, isPreviewOpen, showPublicPreview]);

  if (courseQuery.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16"><ContentLoading label={t("course.loading")} /></main>
        <Footer />
      </div>
    );
  }

  if (courseQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16">
          <div className="flex min-h-[60vh] items-center justify-center px-4">
            <div className="max-w-md rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
              <h1 className="text-2xl font-serif">{t("course.errorTitle")}</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {t("course.errorBody", { site: site.name })}
              </p>
              <Button onClick={() => void courseQuery.refetch()} className="mt-6 rounded-full">
                {t("course.retry")}
              </Button>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!course) return <NotFound />;

  const modules = course.modules;
  const totalLessons = modules
    .map(module => module.lessons.length)
    .reduce((total, count) => total + count, 0);
  // partial: signed in without a Learning Pass; free modules are complete, the rest locked
  const isPartial = course.contentState === "partial";
  const requiredQuizIds = course.contentState === "full" || isPartial
    ? course.modules.filter(module => "quiz" in module && module.quiz).map(module => module.id)
    : [];
  const requiredQuizCount = requiredQuizIds.length;
  const progress = getCourseProgress(course.slug, totalLessons, requiredQuizIds);
  const lastLesson = getLastLesson(course.slug);
  const allLessonsComplete = totalLessons > 0 && progress.lessonPercentage === 100;

  const firstLesson = modules[0]?.lessons[0];
  const requiresLearningPass =
    course.accessLevel === "exclusive" && course.isLocked;
  const canLearn =
    isSignedIn &&
    (course.accessLevel === "free" || (course.hasAccess && !course.isLocked));
  const freeLessonSlugs = new Set(
    modules.filter(module => module.isFree).flatMap(module => module.lessons.map(lesson => lesson.slug)),
  );
  const canLearnModule = (module: (typeof modules)[number]) =>
    canLearn || (isPartial && module.isFree === true);
  const firstFreeLesson = modules.find(module => module.isFree)?.lessons[0];
  const startHref = isPartial
    ? `/course/${course.slug}/lesson/${lastLesson && freeLessonSlugs.has(lastLesson) ? lastLesson : firstFreeLesson?.slug ?? ""}`
    : lastLesson
      ? `/course/${course.slug}/lesson/${lastLesson}`
      : firstLesson
        ? `/course/${course.slug}/lesson/${firstLesson.slug}`
        : '#';
  const requestedLessonHref = (hasFreeModules ? firstFreeLesson : firstLesson)
    ? `/course/${course.slug}/lesson/${(hasFreeModules ? firstFreeLesson : firstLesson)!.slug}`
    : `/course/${course.slug}`;
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(requestedLessonHref)}`;
  const previewSignInHref = `/sign-in?returnTo=${encodeURIComponent(
    `/course/${course.slug}/lesson/${activePreviewSlug}`,
  )}`;

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Navbar />
      
      <main className="flex-1 pt-24 pb-24">
        {/* Header Section */}
        <div className="bg-card/30 border-b border-border/50 pb-16">
          <div className="container px-4 mx-auto max-w-4xl pt-8">
            <Link href="/learn" className="inline-flex items-center text-sm text-muted-foreground hover:text-primary transition-colors mb-8">
              <ArrowLeft className="w-4 h-4 mr-2" /> {t("course.backToCatalog")}
            </Link>

            <div className="flex flex-wrap gap-3 mb-6">
              <Badge className="bg-primary/10 text-primary border-transparent hover:bg-primary/20">
                {course.topic}
              </Badge>
              <Badge variant="outline" className="border-border/80">
                {getCourseTypeLabel(course.type)}
              </Badge>
              <Badge className={course.accessLevel === "exclusive"
                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-transparent"
                : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-transparent"
              }>
                {course.accessLevel === "exclusive" ? t("course.accessExclusive") : t("course.accessFree")}
              </Badge>
            </div>

            <h1 className="text-4xl md:text-5xl font-serif font-medium tracking-tight mb-6 text-balance">
              {course.title}
            </h1>
            
            <p className="max-w-2xl text-lg leading-8 text-foreground/70 md:text-xl md:leading-9">
              {course.shortDescription}
            </p>

            <div className="flex flex-wrap items-center gap-6 text-sm text-foreground/80 mb-10 bg-background/50 p-4 rounded-xl border border-border/50 inline-flex">
              <div className="flex items-center gap-2"><Clock className="w-4 h-4 text-muted-foreground" /> {course.estimatedTime}</div>
              <div className="flex items-center gap-2"><BarChart className="w-4 h-4 text-muted-foreground" /> {getDifficultyLabel(course.difficulty)}</div>
              <div className="flex items-center gap-2"><Globe className="w-4 h-4 text-muted-foreground" /> {course.language}</div>
              <div className="flex items-center gap-2"><Play className="w-4 h-4 text-muted-foreground" /> {t("course.lessonCount", { count: totalLessons })}</div>
              {requiredQuizCount > 0 && <div className="flex items-center gap-2"><ClipboardCheck className="w-4 h-4 text-muted-foreground" /> {t("course.assessmentCount", { count: requiredQuizCount })}</div>}
            </div>

            <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
              {!isAuthLoaded ? (
                <Button size="lg" disabled className="h-14 px-8 text-lg rounded-full shadow-md">
                  {t("course.loadingButton")}
                </Button>
              ) : !isSignedIn ? (
                <Link href={signInHref}>
                  <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md">
                    {hasFreeModules ? t("course.signUpFreeToStart") : t("course.signInToStart")}
                  </Button>
                </Link>
              ) : requiresLearningPass && isPartial ? (
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Link href={startHref}>
                    <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md">
                      {progress.completed > 0 ? t("course.continueFreePart") : t("course.startFreePart")}
                    </Button>
                  </Link>
                  <LearningPassCheckoutButton label={t("course.unlockAllWithPass")} className="h-14 rounded-full px-8 text-lg" />
                </div>
              ) : requiresLearningPass ? (
                <LearningPassCheckoutButton label={t("course.unlockWithPass")} className="h-14 rounded-full px-8 text-lg shadow-md" />
              ) : (
                <Link href={startHref}>
                  <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md">
                    {progress.completed > 0 ? t("course.continueLearning") : t("course.startCourse")}
                  </Button>
                </Link>
              )}
              
              {(canLearn || isPartial) && (progress.completed > 0 || progress.passedQuizCount > 0) && (
                <div className="flex flex-col gap-1.5 flex-1 max-w-[240px]">
                  <div className="flex justify-between text-xs font-medium text-muted-foreground">
                    <span>{t("course.progressLabel")}</span>
                    <span>{progress.percentage}%</span>
                  </div>
                  <div className="h-2 bg-secondary rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-primary transition-all duration-500"
                      style={{ width: `${progress.percentage}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                     {t("course.progressSummary", {
                       done: progress.completed,
                       total: totalLessons,
                       passed: progress.passedQuizCount,
                       required: requiredQuizCount,
                     })}
                  </p>
                </div>
              )}
            </div>

            {canLearn && progress.isComplete && (
              <div className="mt-10 flex items-start gap-4 rounded-2xl border border-primary/20 bg-primary/[0.06] p-6">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Trophy className="h-5 w-5" />
                </div>
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-primary">{t("course.achievementEyebrow")}</p>
                  <h2 className="text-2xl font-serif">{t("course.achievementTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t("course.achievementBody")}</p>
                </div>
              </div>
            )}
            {canLearn && !progress.isComplete && allLessonsComplete && requiredQuizCount > progress.passedQuizCount && (
              <div className="mt-10 flex items-start gap-4 rounded-2xl border border-amber-600/25 bg-amber-50/60 p-6 dark:bg-amber-950/20">
                <RotateCcw className="mt-1 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-amber-800 dark:text-amber-300">{t("course.oneStepEyebrow")}</p>
                  <h2 className="text-xl font-serif">{t("course.oneStepTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t("course.oneStepBody")}</p>
                </div>
              </div>
            )}

            {requiresLearningPass && (
              <div className="mt-10 rounded-2xl border border-purple-500/20 bg-purple-500/[0.05] p-5 sm:p-6">
                <div className="flex items-start gap-4">
                  <Lock className="mt-0.5 h-5 w-5 shrink-0 text-purple-600 dark:text-purple-400" />
                  <div>
                    <h2 className="font-serif text-xl">{t("course.passRequiredTitle")}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {[
                        t("course.seeSyllabus"),
                        hasFreeModules
                          ? (isSignedIn ? t("course.freePartsOpenSignedIn") : t("course.freePartsOpenWithAccount"))
                          : null,
                        isSignedIn
                          ? t("course.unlockByPaying", { price: LEARNING_PASS_PRICE_LABEL })
                          : t("course.signInWhenReady"),
                      ].filter(Boolean).join(" ")}
                    </p>
                  </div>
                </div>
                {isSignedIn && (
                  <div className="mt-5 flex flex-col gap-4 rounded-xl border border-border/40 bg-background/60 p-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                      <p><strong className="text-foreground">{t("course.oneTimeFee", { price: LEARNING_PASS_PRICE_LABEL })}</strong> · {t("course.oneTimeFeeDetail")}</p>
                    </div>
                    <LearningPassCheckoutButton label={t("course.unlockFor", { price: LEARNING_PASS_PRICE_LABEL })} className="w-full shrink-0 sm:w-auto" />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Content Section */}
        <div className="container px-4 mx-auto max-w-4xl pt-16">
          <div className="grid md:grid-cols-3 gap-16">
            
            <div className="md:col-span-2 space-y-12">
              <CourseResources courseSlug={course.slug} enabled={canLearn} />

              {course.description.trim() && (
                <section className="space-y-6">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                      {t("course.overviewEyebrow")}
                    </p>
                    <h2 className="mt-3 text-3xl font-serif leading-tight">{t("course.aboutTitle")}</h2>
                  </div>
                  <div className="rounded-2xl border border-border/60 bg-card/45 p-6 shadow-sm md:p-8">
                    <div className="max-w-[68ch] space-y-5 text-base leading-8 text-foreground/75 md:text-lg md:leading-9">
                      {splitCourseDescription(course.description).map((paragraph, index) => (
                        <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {showPublicPreview && previewOptions.length > 0 && (
                <section
                  id="free-course-preview"
                  className="overflow-hidden rounded-2xl border border-primary/20 bg-primary/[0.03]"
                  aria-labelledby="free-preview-heading"
                  data-testid="section-free-course-preview"
                >
                  <div className="border-b border-primary/10 p-6 md:p-8">
                    <Badge className="mb-4 bg-primary/10 text-primary hover:bg-primary/10">
                      {t("course.preview.badge")}
                    </Badge>
                    <h2 id="free-preview-heading" className="text-2xl font-serif">
                      {t("course.preview.heading")}
                    </h2>
                    <p className="mt-2 font-medium">{activePreviewLesson.title}</p>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {activePreviewLesson.summary}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-5 rounded-full"
                      aria-expanded={isPreviewOpen}
                      aria-controls="free-course-preview-content"
                      onClick={() => setIsPreviewOpen((open) => !open)}
                    >
                      <Eye className="mr-2 h-4 w-4" />
                      {isPreviewOpen ? t("course.preview.close") : t("course.preview.open")}
                    </Button>
                    <div className="mt-6 space-y-4" aria-label={t("course.preview.chooseModule")}>
                      {previewOptions.map(({ moduleId, moduleTitle, lesson }) => (
                        <div key={moduleId}>
                          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            {moduleTitle}
                          </p>
                          <button
                            type="button"
                            aria-pressed={isPreviewOpen && activePreviewSlug === lesson.slug}
                            aria-label={t("course.preview.viewLesson", { title: lesson.title })}
                            onClick={() => selectPreview(lesson.slug)}
                            className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                              isPreviewOpen && activePreviewSlug === lesson.slug
                                ? "border-primary/50 bg-primary/10 font-medium"
                                : "border-border/60 bg-background/70"
                            }`}
                          >
                            {lesson.title}
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="mt-5 rounded-xl border border-border/60 bg-background/70 p-4">
                      {course.accessLevel === "exclusive" ? (
                        <>
                          <p className="text-sm text-muted-foreground">
                            {t("course.preview.exclusiveNote")}
                          </p>
                          <LearningPassCheckoutButton label={t("course.unlockWithPass")} className="mt-3 rounded-full" />
                        </>
                      ) : (
                        <>
                          <p className="text-sm text-muted-foreground">
                            {t("course.preview.signInNote")}
                          </p>
                          <Link href={previewSignInHref}>
                            <Button className="mt-3 rounded-full">
                              {t("course.preview.signInToContinue")}
                            </Button>
                          </Link>
                        </>
                      )}
                    </div>
                  </div>

                  {isPreviewOpen && (
                    <div
                      id="free-course-preview-content"
                      className="space-y-5 p-6 md:p-8"
                    >
                      {previewQuery.isLoading ? (
                        <p className="text-sm text-muted-foreground" role="status">
                          {t("course.preview.loading")}
                        </p>
                      ) : previewQuery.isError ? (
                        <div className="space-y-3">
                          <p className="text-sm text-muted-foreground" role="alert">
                            {t("course.preview.error")}
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void previewQuery.refetch()}
                          >
                            {t("course.retry")}
                          </Button>
                        </div>
                      ) : previewQuery.data ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <h3 className="text-xl font-serif">
                              {previewQuery.data.lesson.title}
                            </h3>
                            <span className="text-xs text-muted-foreground">
                              {previewQuery.data.lesson.duration}
                            </span>
                          </div>
                          <LessonVideo
                            courseSlug={course.slug}
                            lessonSlug={previewQuery.data.lesson.slug}
                            title={previewQuery.data.lesson.title}
                            youtubeUrl={previewQuery.data.lesson.youtubeUrl}
                            hideUnavailable
                          />
                          <div
                            className="prose prose-sm max-w-none dark:prose-invert"
                            dangerouslySetInnerHTML={{
                              __html: previewQuery.data.lesson.content,
                            }}
                          />
                        </>
                      ) : null}
                    </div>
                  )}
                </section>
              )}

              <section>
                <h2 className="text-2xl font-serif mb-6">{t("course.syllabusTitle")}</h2>
                <div className="space-y-8">
                  {modules.map((mod) => (
                    <div key={mod.id} className="bg-card/50 rounded-2xl p-6 md:p-8 border border-border/60">
                      <div className="mb-6">
                        <h3 className="text-xl font-medium text-foreground">
                          {mod.title}
                          {mod.isFree && course.accessLevel === "exclusive" && (
                            <Badge className="ml-3 align-middle bg-primary/10 text-primary hover:bg-primary/10">
                              {isSignedIn ? t("course.moduleFree") : t("course.moduleFreeWithAccount")}
                            </Badge>
                          )}
                        </h3>
                        {mod.description && <p className="text-muted-foreground mt-2">{mod.description}</p>}
                      </div>
                      
                       <div className="space-y-3">
                        {mod.lessons.map(lesson => {
                          const isCompleted = canLearnModule(mod) && progress.completedList.includes(lesson.slug);
                           const previewable =
                              showPublicPreview && !canLearnModule(mod) &&
                             previewOptions.some(
                               ({ moduleId, lesson: selectedLesson }) =>
                                 moduleId === mod.id && selectedLesson.slug === lesson.slug,
                             );
                          const lessonRow = (
                            <div className="flex items-start gap-4">
                                <div className="mt-0.5 shrink-0">
                                  {isCompleted ? (
                                    <CheckCircle2 className="w-5 h-5 text-primary" />
                                   ) : previewable ? (
                                     <Eye className="w-5 h-5 text-primary/70" />
                                  ) : !canLearnModule(mod) ? (
                                    <Lock className="w-5 h-5 text-muted-foreground/50 group-hover:text-primary/60 transition-colors" />
                                  ) : (
                                    <Circle className="w-5 h-5 text-muted-foreground/30 group-hover:text-primary/50 transition-colors" />
                                  )}
                                </div>
                                <div className="flex-1">
                                  <div className="flex justify-between items-start gap-4 mb-1">
                                    <h5 className="font-medium text-foreground group-hover:text-primary transition-colors">
                                      {lesson.title}
                                    </h5>
                                    <span className="text-xs text-muted-foreground whitespace-nowrap bg-muted px-2 py-0.5 rounded-md">
                                      {lesson.duration}
                                    </span>
                                  </div>
                                  <p className="text-sm text-muted-foreground line-clamp-2">
                                    {lesson.summary}
                                  </p>
                                   {previewable && (
                                     <span className="mt-2 inline-block text-xs font-medium text-primary">
                                       {t("course.viewPreview")}
                                     </span>
                                   )}
                                </div>
                              </div>
                          );
                          const rowClassName = "group block w-full rounded-xl border border-border/40 bg-background p-4 text-left transition-all hover:border-primary/30 hover:shadow-sm";
                          return previewable ? (
                            <button
                              key={lesson.slug}
                              type="button"
                              aria-label={t("course.previewLesson", { title: lesson.title })}
                              onClick={() => selectPreview(lesson.slug)}
                              className={rowClassName}
                            >
                              {lessonRow}
                            </button>
                          ) : (
                            <Link
                              key={lesson.slug}
                              href={`/course/${course.slug}/lesson/${lesson.slug}`}
                              className={rowClassName}
                            >
                              {lessonRow}
                            </Link>
                          );
                        })}
                      </div>
                       {canLearnModule(mod) && "quiz" in mod && mod.quiz && (() => {
                         const quizResult = getQuizResult(course.slug, mod.id);
                         const quizLesson = mod.lessons[mod.lessons.length - 1];
                         return (
                           <Link
                             href={quizLesson ? `/course/${course.slug}/lesson/${quizLesson.slug}` : '#'}
                             className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-4 transition-colors hover:border-primary/40 hover:bg-primary/[0.08]"
                           >
                             <div className="flex items-start gap-3">
                               <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                               <div>
                                 <p className="font-medium text-foreground">{mod.quiz.title}</p>
                                 <p className="mt-1 text-xs text-muted-foreground">
                                   {quizResult
                                      ? t("course.quizBestScore", {
                                          score: quizResult.bestScore ?? quizResult.score,
                                          total: quizResult.total,
                                          attempts: quizResult.attempts,
                                        })
                                      : t("course.quizRequired")}
                                 </p>
                               </div>
                             </div>
                             <Badge className={quizResult?.passed ? "bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300" : "bg-background text-primary hover:bg-background"}>
                               {quizResult?.passed ? t("course.quizPassed") : t("course.takeQuiz")}
                             </Badge>
                           </Link>
                         );
                       })()}
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <aside>
              <div className="sticky top-24 space-y-8">
                <div className="bg-secondary/30 rounded-2xl p-6 border border-border/50">
                  <h3 className="font-serif text-lg mb-4">{t("course.outcomesTitle")}</h3>
                  <ul className="space-y-4">
                    {course.outcomes.map((outcome, i) => (
                      <li key={i} className="flex items-start gap-3 text-sm text-foreground/80">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{outcome}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </aside>

          </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}

function splitCourseDescription(description: string): string[] {
  return description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}
