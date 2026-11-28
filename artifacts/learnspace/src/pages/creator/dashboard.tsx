import React from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import { Plus, BookOpen, AlertTriangle, FileEdit, LayoutDashboard, FileText, CalendarClock, Ticket, UploadCloud, Users, MailWarning, Mail } from 'lucide-react';
import { site } from '@workspace/site-config';
import { t, formatDate } from '@/i18n';
import { useProgress } from '@/hooks/use-progress';
import {
  useListCreatorCourses,
  useCreateCreatorCourse,
  getListCreatorCoursesQueryKey,
  useGetCreatorAccess,
  getGetCreatorAccessQueryKey,
} from '@workspace/api-client-react';

import { Navbar } from '@/components/navbar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { getCourseTypeLabel } from '@/lib/course-labels';

function getApiStatus(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status?: unknown }).status)
    : undefined;
}

export default function CreatorDashboard() {
  const { isAuthLoading, isAuthenticated } = useProgress();
  const { userId } = useAuth();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  
  const { data: courses, isLoading, error } = useListCreatorCourses({
    query: {
      enabled: isAuthenticated && !isAuthLoading,
      queryKey: [...getListCreatorCoursesQueryKey(), userId]
    }
  });

  const createCourse = useCreateCreatorCourse();
  const { data: creatorAccess } = useGetCreatorAccess({
    query: { enabled: isAuthenticated && !isAuthLoading, queryKey: [...getGetCreatorAccessQueryKey(), userId], staleTime: 0, refetchOnMount: 'always' },
  });

  React.useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      setLocation('/sign-in');
    }
  }, [isAuthLoading, isAuthenticated, setLocation]);

  if (isAuthLoading) return null;

  if (getApiStatus(error) === 403) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <Navbar />
        <main className="flex-1 container mx-auto px-4 max-w-6xl py-24 flex items-center justify-center">
          <div className="max-w-md text-center space-y-6 bg-card p-8 border border-border rounded-xl shadow-sm">
            <div className="mx-auto w-12 h-12 bg-destructive/10 rounded-full flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6 text-destructive" />
            </div>
            <h1 className="text-2xl font-serif font-medium">{t('creator.dashboard.restrictedTitle')}</h1>
            <p className="text-muted-foreground">
              {t('creator.dashboard.restrictedBody')}
            </p>
            <Button variant="outline" onClick={() => setLocation('/')}>
              {t('creator.dashboard.backHome')}
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const handleCreateDraft = () => {
    const slug = `draft-${Date.now()}`;
    createCourse.mutate(
      {
        data: {
          slug,
          title: t('creator.dashboard.untitledCourse'),
          shortDescription: '',
          description: '',
          type: 'course',
          topic: 'general',
          language: t('creator.dashboard.draftLanguage'),
          difficulty: 'beginner',
          estimatedTime: t('creator.dashboard.draftEstimatedTime'),
          outcomes: [],
          featured: false,
          accent: 'bg-sky-500',
          accessLevel: 'free',
          modules: [],
          status: 'draft',
          sortOrder: 0
        }
      },
      {
        onSuccess: (newCourse) => {
          queryClient.invalidateQueries({ queryKey: getListCreatorCoursesQueryKey() });
          setLocation(`/creator/${newCourse.slug}`);
        },
        onError: () => {
          toast({
            title: t('creator.dashboard.createFailedTitle'),
            description: t('creator.dashboard.createFailedBody'),
            variant: 'destructive',
          });
        }
      }
    );
  };

  return (
    <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9]">
      <header className="sticky top-0 inset-x-0 z-50 bg-[#1F201C]/90 backdrop-blur-md border-b border-white/10">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between max-w-6xl">
          <div className="flex items-center gap-6">
            <Link href="/" className="font-serif text-xl font-semibold tracking-tight hover:opacity-80 transition-opacity">
              {site.name} <span className="text-[#bf5a46]">{t('creator.dashboard.brandSuffix')}</span>
            </Link>
          </div>
          <div className="flex items-center gap-4">
            <Button variant="outline" size="sm" onClick={() => setLocation('/learn')} className="rounded-full bg-transparent border-white/20 text-white hover:bg-white/10">
              {t('creator.dashboard.exitWorkspace')}
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 max-w-6xl py-12">
        <div className="flex items-end justify-between mb-10">
          <div>
            <h1 className="text-3xl font-serif font-medium mb-2 tracking-tight">{t('creator.dashboard.title')}</h1>
            <p className="text-white/60">{t('creator.dashboard.subtitle')}</p>
          </div>
          <Button 
            onClick={handleCreateDraft} 
            disabled={createCourse.isPending}
            className="rounded-full bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90 border-0"
          >
            {createCourse.isPending ? t('creator.dashboard.creating') : (
              <>
                <Plus className="w-4 h-4 mr-2" />
                {t('creator.dashboard.newDraft')}
              </>
            )}
          </Button>
        </div>
        <div className="mb-10 grid gap-5 md:grid-cols-2">
          {site.sections.blog && (
            <Link href="/creator/blog" className="flex items-center justify-between gap-5 rounded-xl border border-white/10 bg-[#282924] p-5 transition hover:border-white/20 hover:bg-[#2F302A]">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#bf5a46]/15 text-[#e5836d]"><FileText className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.blogTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.blogBody')}</p></div>
              </div>
              <span className="text-sm text-[#e5836d]">{t('creator.dashboard.blogCta')}</span>
            </Link>
          )}
          {site.sections.workshops && (
            <Link href="/creator/workshops" className="flex items-center justify-between gap-5 rounded-xl border border-white/10 bg-[#282924] p-5 transition hover:border-white/20 hover:bg-[#2F302A]">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#bf5a46]/15 text-[#e5836d]"><CalendarClock className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.workshopsTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.workshopsBody')}</p></div>
              </div>
              <span className="text-sm text-[#e5836d]">{t('creator.dashboard.workshopsCta')}</span>
            </Link>
          )}
          {site.sections.learningPass && (
            <Link href="/creator/learning-pass" className="flex items-center justify-between gap-5 rounded-xl border border-white/10 bg-[#282924] p-5 transition hover:border-white/20 hover:bg-[#2F302A] md:col-span-2">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#bf5a46]/15 text-[#e5836d]"><Ticket className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.passTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.passBody')}</p></div>
              </div>
              <span className="hidden shrink-0 text-sm text-[#e5836d] sm:inline">{t('creator.dashboard.passCta')}</span>
            </Link>
          )}
          {creatorAccess?.isAdmin && (
            <Link href="/admin/users" data-testid="link-admin-users" className="flex items-center justify-between gap-5 rounded-xl border border-[#BF5A46]/30 bg-[#BF5A46]/10 p-5 transition hover:border-[#E5836D]/60 hover:bg-[#BF5A46]/15 md:col-span-2">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#BF5A46]/20 text-[#E5836D]"><Users className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.adminUsersTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.adminUsersBody')}</p></div>
              </div>
              <span className="hidden shrink-0 text-sm text-[#E5836D] sm:inline">{t('creator.dashboard.openPanel')}</span>
            </Link>
          )}
          {creatorAccess?.isAdmin && (
            <Link href="/admin/course-announcements" data-testid="link-admin-course-announcements" className="flex items-center justify-between gap-5 rounded-xl border border-[#BF5A46]/30 bg-[#BF5A46]/10 p-5 transition hover:border-[#E5836D]/60 hover:bg-[#BF5A46]/15 md:col-span-2">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#BF5A46]/20 text-[#E5836D]"><MailWarning className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.adminAnnouncementsTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.adminAnnouncementsBody')}</p></div>
              </div>
              <span className="hidden shrink-0 text-sm text-[#E5836D] sm:inline">{t('creator.dashboard.openPanel')}</span>
            </Link>
          )}
          {creatorAccess?.isAdmin && (
            <Link href="/admin/discord" data-testid="link-admin-discord" className="flex items-center justify-between gap-5 rounded-xl border border-[#BF5A46]/30 bg-[#BF5A46]/10 p-5 transition hover:border-[#E5836D]/60 hover:bg-[#BF5A46]/15 md:col-span-2">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#BF5A46]/20 text-[#E5836D]"><Users className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.adminDiscordTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.adminDiscordBody')}</p></div>
              </div>
              <span className="hidden shrink-0 text-sm text-[#E5836D] sm:inline">{t('creator.dashboard.openPanel')}</span>
            </Link>
          )}
          {creatorAccess?.isAdmin && (
            <Link href="/admin/member-messages" data-testid="link-admin-member-messages" className="flex items-center justify-between gap-5 rounded-xl border border-[#BF5A46]/30 bg-[#BF5A46]/10 p-5 transition hover:border-[#E5836D]/60 hover:bg-[#BF5A46]/15 md:col-span-2">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#BF5A46]/20 text-[#E5836D]"><Mail className="h-5 w-5" /></span>
                <div><h2 className="font-serif text-lg">{t('creator.dashboard.adminMessagesTitle')}</h2><p className="mt-1 text-sm text-white/60">{t('creator.dashboard.adminMessagesBody')}</p></div>
              </div>
              <span className="hidden shrink-0 text-sm text-[#E5836D] sm:inline">{t('creator.dashboard.openPanel')}</span>
            </Link>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map(i => (
              <div key={i} className="rounded-xl border border-white/10 bg-[#282924] p-6 h-48 animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="p-8 border border-destructive/20 bg-destructive/10 rounded-xl text-center">
            <p className="text-destructive font-medium">{t('creator.dashboard.loadFailed')}</p>
          </div>
        ) : courses?.length === 0 ? (
          <div className="text-center py-24 border border-white/10 bg-[#282924] rounded-xl">
            <BookOpen className="w-12 h-12 text-white/20 mx-auto mb-4" />
            <h3 className="text-lg font-medium mb-2">{t('creator.dashboard.emptyTitle')}</h3>
            <p className="text-white/60 mb-6 max-w-sm mx-auto">
              {t('creator.dashboard.emptyBody')}
            </p>
            <Button onClick={handleCreateDraft} disabled={createCourse.isPending} variant="outline" className="bg-transparent border-white/20 text-white hover:bg-white/10">
              {t('creator.dashboard.emptyCta')}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {courses?.map(course => (
              <div key={course.slug} className="group flex h-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#282924] transition-all hover:border-white/20 hover:bg-[#2F302A]">
                <Link href={`/creator/${course.slug}`} className="flex flex-1 flex-col p-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex gap-2">
                      <Badge variant={course.status === 'published' ? 'default' : 'secondary'} className={
                        course.status === 'published'
                          ? 'bg-[#407B54]/20 text-[#6CC38A] hover:bg-[#407B54]/20 border border-[#407B54]/30'
                          : 'bg-white/10 text-white/80 hover:bg-white/10 border-0'
                      }>
                        {course.status === 'published' ? t('creator.dashboard.published') : t('creator.dashboard.draft')}
                      </Badge>
                      <Badge variant="outline" className={
                        course.accessLevel === 'exclusive'
                          ? 'border-purple-500/30 text-purple-400 bg-purple-500/10'
                          : 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
                      }>
                        {course.accessLevel === 'exclusive' ? t('creator.dashboard.exclusive') : t('creator.dashboard.free')}
                      </Badge>
                    </div>
                    {course.featured && (
                      <Badge variant="outline" className="border-[#bf5a46]/30 text-[#bf5a46] bg-[#bf5a46]/10">
                        {t('creator.dashboard.featured')}
                      </Badge>
                    )}
                  </div>
                  <h3 className="text-lg font-serif font-medium mb-2 text-white group-hover:text-[#bf5a46] transition-colors line-clamp-2">
                    {course.title}
                  </h3>
                  <p className="text-sm text-white/60 line-clamp-2 mb-6 flex-1">
                    {course.shortDescription || t('creator.dashboard.noDescription')}
                  </p>
                  
                  <div className="flex items-center text-xs text-white/40 gap-4 mt-auto pt-4 border-t border-white/10">
                    <span className="flex items-center gap-1.5">
                      <FileEdit className="w-3.5 h-3.5" />
                      {formatDate(course.updatedAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    <span className="flex items-center gap-1.5 capitalize">
                      <LayoutDashboard className="w-3.5 h-3.5" />
                      {getCourseTypeLabel(course.type)}
                    </span>
                  </div>
                </Link>
                <Link
                  href={`/creator/${course.slug}?tab=resources`}
                  className="flex items-center gap-2 border-t border-white/10 px-6 py-3 text-sm font-medium text-[#e5836d] transition-colors hover:bg-white/5 hover:text-white"
                  aria-label={t('creator.dashboard.addDataFor', { title: course.title })}
                >
                  <UploadCloud className="h-4 w-4" /> {t('creator.dashboard.addData')}
                </Link>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
