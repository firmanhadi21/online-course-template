import { useParams, Link, useLocation } from "wouter";
import { useProgress, type QuizResult } from "@/hooks/use-progress";
import { ContentLoading } from "@/components/content-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeft, CheckCircle2, Circle, ChevronLeft, ChevronRight, Menu, X, BookOpenCheck, RotateCcw, Trophy, XCircle, Lock } from "lucide-react";
import { KnowledgeCheck, ModuleQuiz } from "@/lib/types";
import NotFound from "@/pages/not-found";
import { useEffect, useState, useMemo } from "react";
import { useGetCourse } from "@workspace/api-client-react";
import { sanitizeLessonHtml } from "@/lib/sanitize-html";
import { LessonVideo } from "@/components/lesson-video";
import { CourseResources } from "@/components/course-resources";
import { LearningPassCheckoutButton } from "@/components/learning-pass";
import { LEARNING_PASS_PRICE_LABEL } from "@/lib/workshop-labels";
import { site } from "@workspace/site-config";
import { t } from "@/i18n";

export function KnowledgeCheckCard({ knowledgeCheck, index }: { knowledgeCheck: KnowledgeCheck; index: number }) {
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const hasAnswered = selectedAnswer !== null;
  const isCorrect = selectedAnswer === knowledgeCheck.correctAnswer;

  return (
    <Card className="border-border/60 bg-card/60">
      <CardHeader className="p-5 pb-3">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-primary">
          <BookOpenCheck className="h-4 w-4" />
           {t("lesson.check.label", { number: index + 1 })}
        </div>
        <CardTitle className="text-lg leading-snug">{knowledgeCheck.question}</CardTitle>
      </CardHeader>
      <CardContent className="p-5 pt-2">
        <div className="space-y-2">
          {knowledgeCheck.options.map((option, optionIndex) => {
            const isSelected = selectedAnswer === optionIndex;
            const isCorrectOption = optionIndex === knowledgeCheck.correctAnswer;
            const optionState = !hasAnswered
              ? "border-border/60 hover:border-primary/50 hover:bg-primary/5"
              : isCorrectOption
                ? "border-green-600/50 bg-green-50 text-green-900 dark:bg-green-950/30 dark:text-green-200"
                : isSelected
                  ? "border-destructive/50 bg-destructive/5 text-destructive"
                  : "border-border/40 opacity-60";

            return (
              <label
                key={option}
                className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${optionState}`}
              >
                <input
                  type="radio"
                  name={`knowledge-check-${knowledgeCheck.id}`}
                  value={optionIndex}
                  checked={isSelected}
                  onChange={() => setSelectedAnswer(optionIndex)}
                  className="sr-only"
                />
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current/30 text-xs font-semibold">
                  {String.fromCharCode(65 + optionIndex)}
                </span>
                <span className="pt-0.5">{option}</span>
                 {hasAnswered && isCorrectOption && <span className="sr-only">{t("lesson.check.correctAnswerSr")}</span>}
                 {hasAnswered && isSelected && !isCorrectOption && <span className="sr-only">{t("lesson.check.wrongChoiceSr")}</span>}
              </label>
            );
          })}
        </div>
        {hasAnswered && (
          <Alert className={`mt-4 ${isCorrect ? "border-green-600/30 bg-green-50/70 dark:bg-green-950/20" : "border-destructive/30 bg-destructive/5"}`}>
            {isCorrect ? <CheckCircle2 className="h-4 w-4 text-green-700" /> : <XCircle className="h-4 w-4 text-destructive" />}
             <AlertTitle>{isCorrect ? t("lesson.check.correct") : t("lesson.check.notQuite")}</AlertTitle>
            <AlertDescription>
              {!isCorrect && (
                 <p className="mb-1 font-medium">{t("lesson.check.correctAnswerIs", { answer: knowledgeCheck.options[knowledgeCheck.correctAnswer] })}</p>
              )}
              <p>{knowledgeCheck.explanation}</p>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

export function ModuleQuizCard({
  quiz,
  existingResult,
  onSubmit,
}: {
  quiz: ModuleQuiz;
  existingResult?: QuizResult;
  onSubmit: (score: number, total: number, passingScore: number) => void;
}) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<QuizResult | undefined>(existingResult);
  const passingScore = quiz.passingScore ?? 70;

  useEffect(() => {
    setResult(existingResult);
  }, [existingResult]);

  const submitQuiz = () => {
    if (Object.keys(answers).length !== quiz.questions.length) return;
    const score = quiz.questions.reduce(
      (total, question, index) => total + (answers[index] === question.correctAnswer ? 1 : 0),
      0,
    );
    const latestPassed = quiz.questions.length > 0 && (score / quiz.questions.length) * 100 >= passingScore;
    const nextResult: QuizResult = {
      score,
      total: quiz.questions.length,
      passed: Boolean(existingResult?.passed) || latestPassed,
      latestPassed,
      bestScore: Math.max(existingResult?.bestScore ?? existingResult?.score ?? 0, score),
      attempts: (existingResult?.attempts ?? 0) + 1,
      attemptIds: existingResult?.attemptIds ?? [],
      lastAttemptAt: new Date().toISOString(),
    };
    setResult(nextResult);
    onSubmit(score, quiz.questions.length, passingScore);
  };

  const retryQuiz = () => {
    setAnswers({});
    setResult(undefined);
  };

  const answeredAll = Object.keys(answers).length === quiz.questions.length;
  const percentage = result ? Math.round((result.score / result.total) * 100) : 0;
  const latestAttemptPassed = result ? (result.latestPassed ?? result.passed) : false;

  return (
    <Card className="overflow-hidden border-primary/20 bg-primary/[0.03]">
      <div className="h-1.5 bg-primary/70" />
      <CardHeader className="p-6 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-primary">
              <Trophy className="h-4 w-4" />
               {t("lesson.quiz.eyebrow")}
            </div>
            <CardTitle className="text-2xl">{quiz.title}</CardTitle>
            <p className="mt-2 text-sm text-muted-foreground">{quiz.description}</p>
          </div>
          {result && (
            <Badge className={result.passed ? "bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300" : "bg-amber-100 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-200"}>
               {result.passed ? t("lesson.quiz.passed") : t("lesson.quiz.tryAgain")}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-6 pt-0">
        <div className="space-y-5">
          {quiz.questions.map((question, index) => {
            const selectedAnswer = answers[index];
            const isCorrect = result && selectedAnswer !== undefined && selectedAnswer === question.correctAnswer;

            return (
              <div key={question.id} className="border-t border-border/50 pt-5 first:border-0 first:pt-0">
                <p className="mb-3 font-medium">
                  {index + 1}. {question.question}
                </p>
                <div className="grid gap-2">
                  {question.options.map((option, optionIndex) => (
                    <label
                      key={option}
                      className={`flex items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${
                        result ? "cursor-default" : "cursor-pointer"
                      } ${
                        selectedAnswer === optionIndex
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border/50 bg-background/50 hover:border-primary/40"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`module-quiz-${question.id}`}
                        value={optionIndex}
                        checked={selectedAnswer === optionIndex}
                        disabled={Boolean(result)}
                        onChange={() => setAnswers(current => ({ ...current, [index]: optionIndex }))}
                        className="sr-only"
                      />
                      <span className="font-semibold text-primary">{String.fromCharCode(65 + optionIndex)}.</span>
                      <span>{option}</span>
                       {result && optionIndex === question.correctAnswer && <span className="sr-only">{t("lesson.check.correctAnswerSr")}</span>}
                       {result && selectedAnswer === optionIndex && optionIndex !== question.correctAnswer && <span className="sr-only">{t("lesson.check.wrongChoiceSr")}</span>}
                    </label>
                  ))}
                </div>
                {result && (
                  <p className={`mt-2 text-sm ${isCorrect ? "text-green-700 dark:text-green-300" : "text-muted-foreground"}`}>
                     {isCorrect ? t("lesson.quiz.correctPrefix") : t("lesson.quiz.reviewPrefix")}
                    {question.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {result && (
          <Alert className={latestAttemptPassed ? "border-green-600/30 bg-green-50/70 dark:bg-green-950/20" : "border-amber-600/30 bg-amber-50/70 dark:bg-amber-950/20"}>
            {latestAttemptPassed ? <CheckCircle2 className="h-4 w-4 text-green-700" /> : <RotateCcw className="h-4 w-4 text-amber-700" />}
            <AlertTitle>
              {latestAttemptPassed
                 ? t("lesson.quiz.passedTitle", { percent: percentage })
                : result.passed
                   ? t("lesson.quiz.practiceTitle", { percent: percentage })
                   : t("lesson.quiz.scoreTitle", { percent: percentage })}
            </AlertTitle>
            <AlertDescription>
              {latestAttemptPassed
                 ? t("lesson.quiz.passedBody")
                : result.passed
                   ? t("lesson.quiz.practiceBody")
                   : t("lesson.quiz.failedBody", { score: passingScore })}
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
             {result ? t("lesson.quiz.attempt", { attempts: result.attempts }) : t("lesson.quiz.answerAll")} · {t("lesson.quiz.passingScore", { score: passingScore })}
          </p>
          {result ? (
            <Button type="button" variant="outline" onClick={retryQuiz} className="rounded-full">
               <RotateCcw className="mr-2 h-4 w-4" /> {t("lesson.quiz.retry")}
            </Button>
          ) : (
            <Button type="button" onClick={submitQuiz} disabled={!answeredAll} className="rounded-full">
               {t("lesson.quiz.submit")}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function LessonReader() {
  const { courseSlug, lessonSlug } = useParams<{ courseSlug: string, lessonSlug: string }>();
  const [_, setLocation] = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  
  const courseQuery = useGetCourse(courseSlug ?? "");
  const course = courseQuery.data;
  const { progress, markLessonComplete, setLastLesson, recordQuizResult, getQuizResult } = useProgress();

  // partial = signed in without a Learning Pass: only lessons of free modules are readable
  const canRead =
    course?.contentState === "full" ||
    (course?.contentState === "partial" &&
      course.modules.some(m => m.isFree && m.lessons.some(l => l.slug === lessonSlug)));

  useEffect(() => {
    if (courseSlug && lessonSlug && canRead) {
      setLastLesson(courseSlug, lessonSlug);
      window.scrollTo(0, 0);
    }
  }, [courseSlug, lessonSlug, course, canRead]);

  const flatLessons = useMemo(() => {
    if (!course) return [];
    if (course.contentState === "full") {
      return course.modules.flatMap(m => m.lessons.map(l => ({ ...l, moduleId: m.id })));
    }
    if (course.contentState === "partial") {
      return course.modules.filter(m => m.isFree).flatMap(m => m.lessons.map(l => ({ ...l, moduleId: m.id })));
    }
    return [];
  }, [course]);

   if (courseQuery.isLoading) return <ContentLoading label={t("lesson.loading")} />;
  if (courseQuery.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
          <h1 className="text-2xl font-serif">{t("lesson.errorTitle")}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {t("lesson.errorBody", { site: site.name })}
          </p>
          <Button onClick={() => void courseQuery.refetch()} className="mt-6 rounded-full">
            {t("lesson.retry")}
          </Button>
        </div>
      </div>
    );
  }
  if (!course) return <NotFound />;

  if (!canRead || (course.contentState !== "full" && course.contentState !== "partial")) {
    return (
      <div className="flex flex-col min-h-screen bg-background">
        <header className="sticky top-0 z-40 bg-background/95 backdrop-blur border-b border-border/50 px-4 h-14 flex items-center">
          <Link href={`/course/${course.slug}`} className="text-sm font-medium hover:text-primary flex items-center">
             <ArrowLeft className="w-4 h-4 mr-2" /> {t("lesson.backToOverview")}
          </Link>
        </header>
        <main className="flex-1 p-4 py-12">
          <div className="mx-auto max-w-3xl">
          <div className="w-full bg-card border border-border/60 rounded-2xl p-8 text-center space-y-4">
            <div className="mx-auto w-12 h-12 bg-muted/50 rounded-full flex items-center justify-center mb-2">
              <Lock className="w-6 h-6 text-muted-foreground" />
            </div>
             <h2 className="text-2xl font-serif font-medium">{t("lesson.lockedTitle")}</h2>
            <p className="text-muted-foreground">
               {t("lesson.lockedBody")}
            </p>
            <div className="flex flex-col justify-center gap-3 pt-3 sm:flex-row">
               <LearningPassCheckoutButton label={t("lesson.unlockFor", { price: LEARNING_PASS_PRICE_LABEL })} />
              <Link href={`/course/${course.slug}`}>
                 <Button variant="outline" className="w-full sm:w-auto">{t("lesson.viewCourseDetails")}</Button>
              </Link>
            </div>
          </div>

          <section className="mt-8" aria-labelledby="locked-syllabus-heading">
             <h2 id="locked-syllabus-heading" className="mb-5 text-2xl font-serif">{t("lesson.syllabusTitle")}</h2>
            <div className="space-y-4">
              {course.modules.map((module) => (
                <div key={module.id} className="rounded-2xl border border-border/60 bg-card/50 p-5">
                  <h3 className="text-lg font-medium">{module.title}</h3>
                  {module.description && <p className="mt-1 text-sm text-muted-foreground">{module.description}</p>}
                  <ul className="mt-4 space-y-2">
                    {module.lessons.map((syllabusLesson) => (
                      <li key={syllabusLesson.slug} className="flex items-start justify-between gap-4 rounded-xl bg-background/70 p-3">
                        <div>
                          <p className="text-sm font-medium">{syllabusLesson.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{syllabusLesson.summary}</p>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">{syllabusLesson.duration}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
          </div>
        </main>
      </div>
    );
  }

  const currentLessonIndex = flatLessons.findIndex(l => l.slug === lessonSlug);
  const lesson = flatLessons[currentLessonIndex];
  
  if (!lesson) return <NotFound />;

  const modules = course.modules || [];
  const prevLesson = currentLessonIndex > 0 ? flatLessons[currentLessonIndex - 1] : null;
  const nextLesson = currentLessonIndex < flatLessons.length - 1 ? flatLessons[currentLessonIndex + 1] : null;
  const isCompleted = progress.completedLessons[course.slug]?.includes(lesson.slug);
  const currentModule = modules.find(module => module.id === lesson.moduleId);
  const isModuleFinalLesson = currentModule?.lessons.at(-1)?.slug === lesson.slug;
  const moduleQuiz = isModuleFinalLesson ? currentModule?.quiz : undefined;

  const toggleComplete = () => {
    markLessonComplete(course.slug, lesson.slug, !isCompleted);
  };

  const handleNext = () => {
    markLessonComplete(course.slug, lesson.slug, true);
    if (nextLesson) {
      setLocation(`/course/${course.slug}/lesson/${nextLesson.slug}`);
    } else {
      setLocation(`/course/${course.slug}`);
    }
  };

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-background">
      
      {/* Mobile Header */}
      <header className="md:hidden sticky top-0 z-40 bg-background/95 backdrop-blur border-b border-border/50 px-4 h-14 flex items-center justify-between">
        <Link href={`/course/${course.slug}`} className="text-sm font-medium hover:text-primary flex items-center">
           <ArrowLeft className="w-4 h-4 mr-2" /> {t("lesson.back")}
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-label={sidebarOpen ? t("lesson.closeOutline") : t("lesson.openOutline")}
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </Button>
      </header>

      {/* Sidebar Overlay (Mobile) */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-30 md:hidden" 
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar Outline */}
      <aside className={`
        fixed inset-y-0 left-0 z-30 w-72 bg-card/50 border-r border-border/50 flex flex-col transition-transform duration-300 ease-in-out
        md:sticky md:translate-x-0 pt-14 md:pt-0
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="p-6 border-b border-border/50 hidden md:block">
          <Link href={`/course/${course.slug}`} className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-primary transition-colors mb-4 uppercase tracking-wider">
            <ArrowLeft className="w-3.5 h-3.5 mr-1" /> {course.title}
          </Link>
           <h2 className="font-serif text-xl leading-tight">{t("lesson.outlineTitle")}</h2>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {modules.map((mod) => (
            <div key={mod.id}>
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 px-2">
                {mod.title}
              </h3>
              <div className="space-y-1">
                {mod.lessons.map(l => {
                  const isCurrent = l.slug === lessonSlug;
                  const isLCompleted = progress.completedLessons[course.slug]?.includes(l.slug);
                  
                  return (
                    <Link 
                      key={l.slug}
                      href={`/course/${course.slug}/lesson/${l.slug}`}
                      className={`
                        flex items-start gap-3 p-2 rounded-lg text-sm transition-colors
                        ${isCurrent ? 'bg-primary/10 text-primary font-medium' : 'text-foreground/70 hover:bg-muted/50 hover:text-foreground'}
                      `}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <div className="mt-0.5 shrink-0">
                        {mod.isLocked ? (
                          <Lock className="w-4 h-4 text-muted-foreground/50" aria-label={t("lesson.locked")} />
                        ) : isLCompleted ? (
                          <CheckCircle2 className={`w-4 h-4 ${isCurrent ? 'text-primary' : 'text-primary/60'}`} />
                        ) : (
                          <Circle className="w-4 h-4 text-muted-foreground/30" />
                        )}
                      </div>
                      <span className="leading-snug">{l.title}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 max-w-3xl mx-auto w-full px-4 py-8 md:py-16">
          
          <div className="mb-10">
            <h1 className="text-3xl md:text-5xl font-serif leading-tight mb-4">{lesson.title}</h1>
            <p className="text-lg text-muted-foreground">{lesson.summary}</p>
          </div>

          <div className="mb-8">
            <CourseResources courseSlug={course.slug} enabled={course.contentState === "full"} />
          </div>

          <LessonVideo
            courseSlug={course.slug}
            lessonSlug={lesson.slug}
            title={lesson.title}
            youtubeUrl={lesson.youtubeUrl}
          />

          <div 
            className="prose prose-stone dark:prose-invert prose-headings:font-serif prose-h3:text-2xl prose-a:text-primary max-w-none mb-16"
            dangerouslySetInnerHTML={{ __html: sanitizeLessonHtml(lesson.content) }}
          />

           {lesson.knowledgeChecks && lesson.knowledgeChecks.length > 0 && (
             <section className="mb-14 space-y-4" aria-labelledby="knowledge-checks-heading">
               <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-widest text-primary">{t("lesson.checksEyebrow")}</p>
                  <h2 id="knowledge-checks-heading" className="text-2xl font-serif">{t("lesson.checksTitle")}</h2>
                  <p className="mt-2 text-muted-foreground">{t("lesson.checksBody")}</p>
               </div>
               {lesson.knowledgeChecks.map((knowledgeCheck, index) => (
                 <KnowledgeCheckCard key={knowledgeCheck.id} knowledgeCheck={knowledgeCheck} index={index} />
               ))}
             </section>
           )}

           {moduleQuiz && (
             <section className="mb-14" aria-labelledby="module-assessment-heading">
                <h2 id="module-assessment-heading" className="sr-only">{t("lesson.moduleAssessment")}</h2>
               <ModuleQuizCard
                 key={lesson.moduleId}
                 quiz={moduleQuiz}
                 existingResult={getQuizResult(course.slug, lesson.moduleId)}
                 onSubmit={(score, total, passingScore) => recordQuizResult(course.slug, lesson.moduleId, score, total, passingScore)}
               />
             </section>
           )}

          {/* Bottom Actions */}
          <div className="border-t border-border/50 pt-8 mt-12 space-y-8">
            <div className="flex items-center justify-between bg-card/40 p-6 rounded-2xl border border-border/60">
              <div className="flex items-center gap-4">
                <Button 
                  variant={isCompleted ? "secondary" : "outline"} 
                  className={`rounded-full ${isCompleted ? 'bg-primary/10 text-primary border-transparent hover:bg-primary/20' : ''}`}
                  onClick={toggleComplete}
                >
                  {isCompleted ? (
                     <><CheckCircle2 className="w-4 h-4 mr-2" /> {t("lesson.completed")}</>
                  ) : (
                     <><Circle className="w-4 h-4 mr-2 text-muted-foreground" /> {t("lesson.markComplete")}</>
                  )}
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              {prevLesson ? (
                <Link href={`/course/${course.slug}/lesson/${prevLesson.slug}`}>
                  <Button variant="ghost" className="text-muted-foreground hover:text-foreground">
                     <ChevronLeft className="w-4 h-4 mr-2" /> {t("lesson.previous")}
                  </Button>
                </Link>
              ) : <div></div>}

              <Button onClick={handleNext} className="rounded-full shadow-md px-6">
                {nextLesson ? (
                   <>{t("lesson.nextLesson")} <ChevronRight className="w-4 h-4 ml-2" /></>
                ) : (
                   <>{t("lesson.finishCourse")} <CheckCircle2 className="w-4 h-4 ml-2" /></>
                )}
              </Button>
            </div>
          </div>

        </div>
      </main>

    </div>
  );
}
