import { Hero } from '@/components/hero';
import { CourseCard } from '@/components/course-card';
import { LearningPass } from '@/components/learning-pass';
import { Footer } from '@/components/footer';
import { Navbar } from '@/components/navbar';
import { useProgress } from '@/hooks/use-progress';
import { Link } from 'wouter';
import { Button } from '@/components/ui/button';
import { useListCourses } from '@workspace/api-client-react';
import { ContentError, ContentLoading } from '@/components/content-state';
import { site } from '@workspace/site-config';
import { t } from '@/i18n';

export default function Home() {
  const { progress } = useProgress();
  const coursesQuery = useListCourses({ sort: 'published' });
  const courses = coursesQuery.data ?? [];
  const activeCourseSlugs = Array.from(new Set([
    ...Object.keys(progress.lastLesson),
    ...Object.keys(progress.completedLessons).filter(
      slug => progress.completedLessons[slug].length > 0
    ),
  ]));

  const featuredCourses = courses.filter(c => c.featured);
  
  // Find top 2 active courses to show in "Continue Learning"
  const continueCourses = courses.filter(c => activeCourseSlugs.includes(c.slug)).slice(0, 2);

  if (coursesQuery.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16"><ContentLoading /></main>
        <Footer />
      </div>
    );
  }

  if (coursesQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16"><ContentError onRetry={() => void coursesQuery.refetch()} /></main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Navbar />
      <main className="flex-1">
        <Hero />
        
        {continueCourses.length > 0 && (
          <section className="py-16 bg-muted/30 border-b border-border/50">
            <div className="container px-4 mx-auto max-w-6xl">
              <div className="flex items-end justify-between mb-8">
                <h2 className="text-2xl md:text-3xl font-serif">{t('nav.continueLearning')}</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {continueCourses.map(course => (
                  <CourseCard key={course.slug} course={course} />
                ))}
              </div>
            </div>
          </section>
        )}

        <section id="resources" className="py-24 bg-card/20">
          <div className="container px-4 mx-auto max-w-6xl">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
              <div className="max-w-xl">
                <h2 className="text-3xl md:text-4xl font-serif mb-4">{t('nav.featuredTopics')}</h2>
                <p className="text-lg text-muted-foreground">
                  {t('nav.featuredTopicsBody')}
                </p>
              </div>
              <Link href="/learn">
                <Button variant="outline" className="rounded-full">
                  {t('nav.fullCatalog')}
                </Button>
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {featuredCourses.map(course => (
                <CourseCard key={course.slug} course={course} />
              ))}
            </div>
          </div>
        </section>

        {site.sections.learningPass && <LearningPass />}
      </main>
      <Footer />
    </div>
  );
}
