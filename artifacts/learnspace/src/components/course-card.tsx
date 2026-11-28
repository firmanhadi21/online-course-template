import { CourseDetail, CourseSummary } from "@workspace/api-client-react";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Clock, BarChart, Eye, Lock } from "lucide-react";
import { useProgress } from "@/hooks/use-progress";
import { useAuth } from "@clerk/react";
import { getCourseTypeLabel, getDifficultyLabel } from "@/lib/course-labels";
import { t } from "@/i18n";

export function getCoursePreviewHref(courseSlug: string) {
  return `/course/${courseSlug}?preview=1#free-course-preview`;
}

export function getCourseCardHref(
  courseSlug: string,
  lastLesson: string | undefined,
  isSignedIn: boolean,
) {
  return isSignedIn && lastLesson
    ? `/course/${courseSlug}/lesson/${lastLesson}`
    : `/course/${courseSlug}`;
}

export function CourseCard({ course }: { course: CourseDetail | CourseSummary }) {
  const { getCourseProgress, getLastLesson } = useProgress();
  const { isLoaded, userId } = useAuth();
  
  const modules = 'modules' in course && course.modules ? course.modules : [];
  const totalLessons = modules.reduce((acc, mod) => acc + mod.lessons.length, 0);
  const requiredQuizIds = "contentState" in course && course.contentState === "full"
    ? course.modules.filter(module => module.quiz).map(module => module.id)
    : [];
  const progress = getCourseProgress(course.slug, totalLessons, requiredQuizIds);
  const lastLesson = getLastLesson(course.slug);
  const isSignedIn = isLoaded && Boolean(userId);
  const hasProgress = isSignedIn && (progress.completed > 0 || Boolean(lastLesson));
  
  const href = getCourseCardHref(course.slug, lastLesson, isSignedIn);

  return (
    <div className="flex h-full flex-col">
      <Link href={href} className="group block min-h-0 flex-1">
        <Card className="relative h-full flex flex-col border-border/50 bg-card hover:bg-muted/50 transition-colors duration-300 overflow-hidden">
          <div className={`h-2 w-full ${course.accent} opacity-80 group-hover:opacity-100 transition-opacity`} />

          <CardHeader className="p-5 flex-1">
            <div className="flex justify-between items-start mb-4 gap-2">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary" className="bg-background/80 font-medium text-[10px] uppercase tracking-wider">
                  {course.topic}
                </Badge>
                <Badge variant="outline" className="font-medium text-[10px] uppercase tracking-wider border-border/60">
                  {getCourseTypeLabel(course.type)}
                </Badge>
                {course.accessLevel === 'exclusive' ? (
                  <Badge className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-transparent font-medium text-[10px] uppercase tracking-wider">
                    {t("catalog.card.exclusive")}
                  </Badge>
                ) : (
                  <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-transparent font-medium text-[10px] uppercase tracking-wider">
                    {t("catalog.card.free")}
                  </Badge>
                )}
              </div>
              {hasProgress && progress.percentage < 100 && (
                <span className="text-[10px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full whitespace-nowrap">
                  {t("catalog.card.percentDone", { percent: progress.percentage })}
                </span>
              )}
              {hasProgress && progress.isComplete && (
                <span className="text-[10px] font-medium text-green-700 bg-green-100 dark:bg-green-900/30 dark:text-green-400 px-2 py-0.5 rounded-full whitespace-nowrap">
                  {t("catalog.card.complete")}
                </span>
              )}
            </div>
            <h3 className="text-xl font-serif leading-tight group-hover:text-primary transition-colors mb-2 text-balance flex items-center gap-2">
              {course.isLocked && <Lock className="w-4 h-4 shrink-0 text-muted-foreground/60" />}
              <span>{course.title}</span>
            </h3>
            <p className="text-sm text-muted-foreground line-clamp-2">
              {course.shortDescription}
            </p>
          </CardHeader>

          <CardFooter className="p-5 pt-0 flex gap-4 text-xs text-muted-foreground font-medium mt-auto border-t border-border/30 mx-5 px-0 pt-4">
            <div className="flex items-center gap-1.5" title={t("catalog.card.difficultyTitle")}>
              <BarChart className="w-3.5 h-3.5" />
              {getDifficultyLabel(course.difficulty)}
            </div>
            <div className="flex items-center gap-1.5" title={t("catalog.card.timeTitle")}>
              <Clock className="w-3.5 h-3.5" />
              {course.estimatedTime}
            </div>
            <div className="flex items-center gap-1.5 ml-auto text-foreground/70 group-hover:text-primary transition-colors">
              {course.isLocked || !isSignedIn
                ? t("catalog.card.viewDetails")
                : hasProgress
                  ? t("catalog.card.continue")
                  : t("catalog.card.start")} &rarr;
            </div>
          </CardFooter>
        </Card>
      </Link>
      {course.accessLevel === "free" && isLoaded && !isSignedIn && (
        <Button asChild variant="outline" className="mt-3 w-full gap-2 rounded-xl text-primary">
          <Link
            href={getCoursePreviewHref(course.slug)}
            data-testid={`link-preview-course-${course.slug}`}
          >
            <Eye className="h-4 w-4" />
            {t("catalog.card.freePreview")}
          </Link>
        </Button>
      )}
    </div>
  );
}
