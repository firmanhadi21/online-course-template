import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'wouter';
import { useForm, useFieldArray, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { 
  ArrowLeft, Save, Globe, EyeOff, Plus, Trash2, GripVertical, 
  Settings, LayoutList, CheckSquare, 
  AlignLeft, AlertCircle, PlayCircle, ChevronUp, ChevronDown, UploadCloud
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { useProgress } from '@/hooks/use-progress';
import { getYouTubeEmbedUrl } from '@/lib/youtube';
import { normalizeCourseType, normalizeDifficulty } from '@/lib/course-labels';
import { site } from '@workspace/site-config';
import { t, formatMoney, getLocale } from '@/i18n';
import { CourseResourcesEditor } from './course-resources-editor';

import {
  useGetCreatorCourse,
  useUpdateCreatorCourse,
  useDeleteCreatorCourse,
  getGetCreatorCourseQueryKey,
  getListCreatorCoursesQueryKey,
  getListCoursesQueryKey,
  getGetCourseQueryKey
} from '@workspace/api-client-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Tabs, TabsList, TabsTrigger,
} from '@/components/ui/tabs';
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

const lessonSchema = z.object({
  slug: z.string().min(1, t('creator.editor.slugRequired')).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, t('creator.editor.slugInvalid')),
  title: z.string().min(1, t('creator.editor.titleRequired')),
  duration: z.string().min(1, t('creator.editor.durationRequired')),
  summary: z.string(),
  content: z.string(),
  youtubeUrl: z.string().refine(
    (value) => value.trim() === '' || getYouTubeEmbedUrl(value) !== null,
    t('creator.editor.youtubeInvalid'),
  ).optional(),
  knowledgeChecks: z.any().optional() // preserve
});

const moduleSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1, t('creator.editor.titleRequired')),
  description: z.string().optional(),
  previewLessonSlug: z.string().optional(),
  isFree: z.boolean().optional(),
  lessons: z.array(lessonSchema),
  quiz: z.any().optional() // preserve
});

const courseSchema = z.object({
  slug: z.string().min(1, t('creator.editor.slugRequired')).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, t('creator.editor.slugInvalid')),
  title: z.string().min(1, t('creator.editor.titleRequired')),
  shortDescription: z.string(),
  description: z.string(),
  type: z.string().min(1, t('creator.editor.typeRequired')),
  topic: z.string().min(1, t('creator.editor.topicRequired')),
  language: z.string().min(1),
  difficulty: z.string().min(1),
  estimatedTime: z.string().min(1),
  outcomes: z.array(z.string()),
  featured: z.boolean(),
  accent: z.string().min(1),
  accessLevel: z.enum(['free', 'exclusive']),
  modules: z.array(moduleSchema),
  status: z.enum(['draft', 'published']),
  sortOrder: z.coerce.number()
}).superRefine((course, context) => {
  if (course.status !== 'published') return;
  course.modules.forEach((module, index) => {
    if (module.lessons.length && !module.lessons.some((lesson) => lesson.slug === module.previewLessonSlug)) {
      context.addIssue({
        code: 'custom',
        path: ['modules', index, 'previewLessonSlug'],
        message: t('creator.editor.previewRequired'),
      });
    }
  });
});

type CourseFormValues = z.infer<typeof courseSchema>;

function getApiStatus(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status?: unknown }).status)
    : undefined;
}

function getApiMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'data' in error &&
    typeof (error as { data?: unknown }).data === 'object' &&
    (error as { data?: object }).data !== null &&
    'error' in ((error as { data: object }).data)
  ) {
    const message = ((error as { data: { error?: unknown } }).data).error;
    if (typeof message === 'string') {
      let translated = message
        .replaceAll(/Module (\d+)/g, t('creator.editor.api.module'))
        .replaceAll(/lesson (\d+)/g, t('creator.editor.api.lesson'))
        .replaceAll(/knowledge check (\d+)/g, t('creator.editor.api.knowledgeCheck'))
        .replaceAll(/assessment question (\d+)/g, t('creator.editor.api.assessmentQuestion'))
        .replaceAll('A course with this slug already exists', t('creator.editor.api.slugExists'))
        .replaceAll('Course not found', t('creator.editor.api.courseNotFound'))
        .replaceAll('Published content must have at least one module', t('creator.editor.api.needsModule'))
        .replaceAll(/uses duplicate question ID "([^"]+)"/g, t('creator.editor.api.duplicateQuestionId'))
        .replaceAll('must have at least two answer options', t('creator.editor.api.twoOptions'))
        .replaceAll('has a correct answer outside its options', t('creator.editor.api.answerOutsideOptions'))
        .replaceAll(/uses duplicate ID "([^"]+)"/g, t('creator.editor.api.duplicateId'))
        .replaceAll('must have at least one lesson before publishing', t('creator.editor.api.needsLesson'))
        .replaceAll(/uses duplicate slug "([^"]+)"/g, t('creator.editor.api.duplicateSlug'))
        .replaceAll('needs a valid YouTube URL', t('creator.editor.api.needsYoutube'))
        .replaceAll('needs content before publishing', t('creator.editor.api.needsContent'))
        .replaceAll('assessment must have at least one question', t('creator.editor.api.needsQuestion'))
        .replaceAll('assessment pass mark must be between 0 and 100', t('creator.editor.api.passMark'));
      // In English the server message is already readable, so show it as is.
      if (translated !== message || getLocale() === 'en') return translated;
    }
  }
  return t('creator.editor.checkAllFields');
}

function getFormPathLabel(segment: string): string {
  const labels: Record<string, string> = {
    slug: t('creator.editor.path.slug'),
    title: t('creator.editor.path.title'),
    duration: t('creator.editor.path.duration'),
    summary: t('creator.editor.path.summary'),
    content: t('creator.editor.path.content'),
    youtubeUrl: t('creator.editor.path.youtubeUrl'),
    modules: t('creator.editor.path.modules'),
    lessons: t('creator.editor.path.lessons'),
    previewLessonSlug: t('creator.editor.path.previewLessonSlug'),
    type: t('creator.editor.path.type'),
    topic: t('creator.editor.path.topic'),
    language: t('creator.editor.path.language'),
    difficulty: t('creator.editor.path.difficulty'),
    estimatedTime: t('creator.editor.path.estimatedTime'),
    outcomes: t('creator.editor.path.outcomes'),
    accent: t('creator.editor.path.accent'),
    accessLevel: t('creator.editor.path.accessLevel'),
    sortOrder: t('creator.editor.path.sortOrder'),
  };
  return labels[segment] ?? segment;
}

function getFormErrorMessage(error: unknown, path: string[] = []): string {
  const FIELD_FALLBACK = t('creator.editor.checkMarkedFields');
  if (!error || typeof error !== 'object') return FIELD_FALLBACK;
  if ('message' in error && typeof error.message === 'string') {
    const location = path.length > 0 ? `${path.map(getFormPathLabel).join(' → ')}: ` : '';
    return `${location}${error.message}`;
  }

  for (const [key, value] of Object.entries(error)) {
    if (key === 'ref' || key === 'type' || key === 'types') continue;
    const message = getFormErrorMessage(value, [...path, key]);
    if (message !== FIELD_FALLBACK) return message;
  }

  return FIELD_FALLBACK;
}

export default function CreatorEditor() {
  const { slug } = useParams();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, isAuthLoading } = useProgress();
  
  const [activeTab, setActiveTab] = useState(
    () => new URLSearchParams(window.location.search).get('tab') === 'resources' ? 'resources' : 'details',
  );

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      setLocation('/sign-in');
    }
  }, [isAuthLoading, isAuthenticated, setLocation]);

  const { data: course, isLoading, error } = useGetCreatorCourse(slug || '', {
    query: { enabled: !!slug && isAuthenticated, queryKey: getGetCreatorCourseQueryKey(slug || '') }
  });

  const updateCourse = useUpdateCreatorCourse();
  const deleteCourse = useDeleteCreatorCourse();

  const form = useForm<CourseFormValues>({
    resolver: zodResolver(courseSchema),
    defaultValues: {
      slug: '', title: '', shortDescription: '', description: '',
      type: 'course', topic: t('creator.editor.defaultTopic'), language: t('creator.editor.defaultLanguage'), difficulty: 'beginner',
      estimatedTime: '', outcomes: [], featured: false, accent: 'blue',
      accessLevel: 'free',
      modules: [], status: 'draft', sortOrder: 0
    }
  });

  const initializedForSlug = useRef<string | null>(null);

  useEffect(() => {
    if (course && initializedForSlug.current !== slug) {
      initializedForSlug.current = slug || null;
      form.reset({
        ...course,
        type: normalizeCourseType(course.type),
        difficulty: normalizeDifficulty(course.difficulty),
        modules: course.modules || []
      });
    }
  }, [course, slug, form]);

  const { isDirty } = form.formState;
  
  const statusBeforeToggle = useRef<CourseFormValues['status'] | null>(null);

  const restoreStatusAfterFailedToggle = () => {
    if (statusBeforeToggle.current) {
      form.setValue('status', statusBeforeToggle.current, { shouldDirty: false });
      statusBeforeToggle.current = null;
    }
  };

  const onSubmit = (data: CourseFormValues) => {
    if (!slug) return;
    
    // Form is valid, perform mutation
    updateCourse.mutate({ slug, data }, {
      onSuccess: (updated) => {
        statusBeforeToggle.current = null;
        toast({
          title: updated.status === 'published' ? t('creator.editor.publishedTitle') : t('creator.editor.savedTitle'),
          description: t('creator.editor.savedBody'),
        });
        
        // Invalidate caches
        queryClient.invalidateQueries({ queryKey: getListCreatorCoursesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetCreatorCourseQueryKey(slug) });
        queryClient.invalidateQueries({ queryKey: getListCoursesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(slug) });
        queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(updated.slug) });
        queryClient.invalidateQueries({ queryKey: getGetCreatorCourseQueryKey(updated.slug) });
        
        // If slug changed, navigate to new slug
        if (updated.slug !== slug) {
          setLocation(`/creator/${updated.slug}`);
        } else {
          // Reset dirty state with new values
          form.reset(updated);
        }
      },
      onError: (err) => {
        restoreStatusAfterFailedToggle();
        toast({
          title: t('creator.editor.saveFailed'),
          description: getApiMessage(err),
          variant: 'destructive',
        });
      }
    });
  };

  const onInvalid = (errors: unknown) => {
    restoreStatusAfterFailedToggle();
    toast({
      title: t('creator.editor.saveFailed'),
      description: getFormErrorMessage(errors),
      variant: 'destructive',
    });
  };

  const submitCourse = () => {
    if (!form.getValues('type')) {
      form.setValue('type', normalizeCourseType(course?.type));
    }
    if (!form.getValues('difficulty')) {
      form.setValue('difficulty', normalizeDifficulty(course?.difficulty));
    }
    form.handleSubmit(onSubmit, onInvalid)();
  };

  const handlePublishToggle = () => {
    const currentStatus = form.getValues('status');
    statusBeforeToggle.current = currentStatus;
    form.setValue('status', currentStatus === 'published' ? 'draft' : 'published', { shouldDirty: true });
    submitCourse();
  };

  const removeCourse = () => {
    if (!slug) return;
    deleteCourse.mutate({ slug }, {
      onSuccess: () => {
        queryClient.removeQueries({ queryKey: getGetCreatorCourseQueryKey(slug) });
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: getListCreatorCoursesQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListCoursesQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(slug) }),
        ]);
        toast({
          title: t('creator.editor.deletedTitle'),
          description: t('creator.editor.deletedBody'),
        });
        setLocation('/creator');
      },
      onError: (error) => {
        toast({
          title: t('creator.editor.deleteFailed'),
          description: getApiMessage(error),
          variant: 'destructive',
        });
      },
    });
  };

  if (isAuthLoading || !isAuthenticated || isLoading) {
    return (
      <div className="min-h-screen bg-[#1F201C] flex flex-col">
        <header className="h-16 border-b border-white/10 flex items-center px-4">
          <Skeleton className="h-8 w-32 bg-white/5" />
        </header>
        <div className="flex-1 p-8">
          <Skeleton className="h-[600px] w-full max-w-4xl mx-auto bg-white/5 rounded-xl" />
        </div>
      </div>
    );
  }

  if (getApiStatus(error) === 403) {
    return (
      <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9] flex items-center justify-center p-4">
        <div className="max-w-md text-center space-y-5 rounded-xl border border-white/10 bg-[#282924] p-8">
          <AlertCircle className="w-12 h-12 text-[#bf5a46] mx-auto" />
          <h2 className="text-2xl font-serif font-medium">{t('creator.editor.accessRequiredTitle')}</h2>
          <p className="text-white/60">
            {t('creator.editor.accessRequiredBody')}
          </p>
          <Button onClick={() => setLocation('/')} variant="outline" className="bg-transparent border-white/20 text-white">
            {t('creator.editor.backToSite', { site: site.name })}
          </Button>
        </div>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div className="min-h-screen bg-[#1F201C] flex items-center justify-center p-4">
        <div className="text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
          <h2 className="text-xl font-medium text-white">{t('creator.editor.notFound')}</h2>
          <Button onClick={() => setLocation('/creator')} variant="outline" className="bg-transparent border-white/20 text-white">
            {t('creator.editor.backToDashboard')}
          </Button>
        </div>
      </div>
    );
  }

  const currentStatus = form.watch('status');

  return (
    <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9] flex flex-col">
      <header className="sticky top-0 z-50 bg-[#1F201C]/95 backdrop-blur-sm border-b border-white/10">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => setLocation('/creator')} className="text-white/60 hover:text-white hover:bg-white/10" aria-label={t('creator.editor.backToDashboardAria')}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div className="hidden sm:flex flex-col">
              <div className="flex items-center gap-2">
                <h1 className="font-serif font-medium text-lg tracking-tight leading-none truncate max-w-[200px] sm:max-w-md">
                  {form.watch('title') || t('creator.editor.untitled')}
                </h1>
                <Badge variant="outline" className={currentStatus === 'published' ? 'border-[#407B54] text-[#6CC38A] bg-[#407B54]/10' : 'border-white/20 text-white/60 bg-white/5'}>
                  {currentStatus === 'published' ? t('creator.editor.published') : t('creator.editor.draft')}
                </Badge>
                {isDirty && <span className="w-2 h-2 rounded-full bg-[#bf5a46]" title={t('creator.editor.unsaved')} />}
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <Button 
              variant="outline" 
              className="bg-transparent border-white/20 text-white hover:bg-white/10"
              onClick={submitCourse}
              disabled={!isDirty || updateCourse.isPending}
            >
              <Save className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">{t('creator.editor.saveChanges')}</span>
            </Button>
            <Button
              onClick={handlePublishToggle}
              disabled={updateCourse.isPending}
              className={currentStatus === 'published' ? 'bg-white/10 text-white hover:bg-white/20 border-0' : 'bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90 border-0'}
            >
              {currentStatus === 'published' ? (
                <><EyeOff className="w-4 h-4 mr-2" /> {t('creator.editor.unpublish')}</>
              ) : (
                <><Globe className="w-4 h-4 mr-2" /> {t('creator.editor.publish')}</>
              )}
            </Button>
          </div>
        </div>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="md:hidden sticky top-16 z-40 border-b border-white/10 bg-[#1F201C]/95 px-3 py-2 backdrop-blur-sm"
      >
        <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto bg-white/5">
          <TabsTrigger value="settings" className="shrink-0 px-3 text-xs">{t('creator.editor.tabSettings')}</TabsTrigger>
          <TabsTrigger value="details" className="shrink-0 px-3 text-xs">{t('creator.editor.tabDetailsShort')}</TabsTrigger>
          <TabsTrigger value="outcomes" className="shrink-0 px-3 text-xs">{t('creator.editor.tabOutcomesShort')}</TabsTrigger>
          <TabsTrigger value="curriculum" className="shrink-0 px-3 text-xs">{t('creator.editor.tabContentShort')}</TabsTrigger>
          <TabsTrigger value="resources" className="shrink-0 px-3 text-xs">{t('creator.editor.tabResources')}</TabsTrigger>
        </TabsList>
      </Tabs>

      <main className="flex-1 flex overflow-hidden">
        {/* Left Sidebar Tabs */}
        <div className="w-64 border-r border-white/10 bg-[#1F201C] p-4 flex flex-col gap-2 shrink-0 hidden md:flex">
          <div className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2 px-3">{t('creator.editor.sidebarTitle')}</div>
          <TabButton active={activeTab === 'settings'} onClick={() => setActiveTab('settings')} icon={<Settings className="w-4 h-4"/>} label={t('creator.editor.tabSettings')} />
          <TabButton active={activeTab === 'details'} onClick={() => setActiveTab('details')} icon={<AlignLeft className="w-4 h-4"/>} label={t('creator.editor.tabDetails')} />
          <TabButton active={activeTab === 'outcomes'} onClick={() => setActiveTab('outcomes')} icon={<CheckSquare className="w-4 h-4"/>} label={t('creator.editor.tabOutcomes')} />
          <TabButton active={activeTab === 'curriculum'} onClick={() => setActiveTab('curriculum')} icon={<LayoutList className="w-4 h-4"/>} label={t('creator.editor.tabCurriculum')} />
          <TabButton active={activeTab === 'resources'} onClick={() => setActiveTab('resources')} icon={<UploadCloud className="w-4 h-4"/>} label={t('creator.editor.tabResources')} />
        </div>

        {/* Form Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8">
          <div className="max-w-3xl mx-auto pb-32">
            <form
              id="course-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitCourse();
              }}
              className="space-y-8"
            >
              
              <div className={activeTab === 'settings' ? 'block' : 'hidden md:hidden'}>
                <SectionHeader title={t('creator.editor.tabSettings')} description={t('creator.editor.settingsDescription')} />
                <div className="space-y-6 bg-[#282924] p-6 rounded-xl border border-white/10">
                  <p className="text-sm leading-relaxed text-white/60">
                    {t('creator.editor.announcementNote')}
                  </p>
                  <div className="grid gap-2">
                    <Label className="text-white/80">{t('creator.editor.fieldSlug')}</Label>
                    <Input {...form.register('slug')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]" placeholder={t('creator.editor.fieldSlugPlaceholder')} />
                    {form.formState.errors.slug && <p className="text-destructive text-sm">{form.formState.errors.slug.message}</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label className="text-white/80">{t('creator.editor.fieldAccess')}</Label>
                    <select
                      {...form.register('accessLevel')}
                      className="flex h-10 w-full rounded-md border border-white/10 bg-[#1F201C] px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#bf5a46]"
                    >
                      <option value="free">{t('creator.editor.accessFree')}</option>
                      <option value="exclusive">{t('creator.editor.accessExclusive')}</option>
                    </select>
                    {form.formState.errors.accessLevel && (
                      <p className="text-destructive text-sm">{form.formState.errors.accessLevel.message}</p>
                    )}
                    <p className="text-sm text-white/50 mt-1">
                      {form.watch('accessLevel') === 'exclusive'
                        ? t('creator.editor.accessExclusiveHelp', { price: formatMoney(site.learningPass.price) })
                        : t('creator.editor.accessFreeHelp')}
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Label className="text-white/80">{t('creator.editor.fieldSortOrder')}</Label>
                    <Input type="number" {...form.register('sortOrder')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]" />
                  </div>
                  <div className="flex flex-row items-center justify-between rounded-lg border border-white/10 bg-[#1F201C] p-4">
                    <div className="space-y-0.5">
                      <Label className="text-base text-white/90">{t('creator.editor.fieldFeatured')}</Label>
                      <p className="text-sm text-white/50">{t('creator.editor.fieldFeaturedHelp')}</p>
                    </div>
                    <Controller
                      control={form.control}
                      name="featured"
                      render={({ field }) => (
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      )}
                    />
                  </div>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={deleteCourse.isPending}
                        className="w-full border-red-400/30 bg-transparent text-red-300 hover:bg-red-400/10 hover:text-red-200"
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        {deleteCourse.isPending ? t('creator.editor.deleting') : t('creator.editor.deleteCourse')}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t('creator.editor.deleteConfirmTitle')}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {t('creator.editor.deleteConfirmBody')}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t('creator.editor.cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={removeCourse}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          {t('creator.editor.deleteConfirm')}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>

              <div className={activeTab === 'details' ? 'block' : 'hidden md:hidden'}>
                <SectionHeader title={t('creator.editor.tabDetails')} description={t('creator.editor.detailsDescription')} />
                <div className="space-y-6 bg-[#282924] p-6 rounded-xl border border-white/10">
                  <div className="grid gap-2">
                    <Label className="text-white/80">{t('creator.editor.fieldTitle')}</Label>
                    <Input {...form.register('title')} className="bg-[#1F201C] border-white/10 text-white text-lg font-serif focus-visible:ring-[#bf5a46]" />
                    {form.formState.errors.title && <p className="text-destructive text-sm">{form.formState.errors.title.message}</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label className="text-white/80">{t('creator.editor.fieldShortDescription')}</Label>
                    <Textarea {...form.register('shortDescription')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46] min-h-[80px]" placeholder={t('creator.editor.fieldShortDescriptionPlaceholder')} />
                  </div>
                  <div className="grid gap-2">
                    <Label className="text-white/80">{t('creator.editor.fieldDescription')}</Label>
                    <Textarea {...form.register('description')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46] min-h-[160px]" placeholder={t('creator.editor.fieldDescriptionPlaceholder')} />
                  </div>
                  <div className="grid grid-cols-2 gap-6">
                    <div className="grid gap-2">
                      <Label className="text-white/80">{t('creator.editor.fieldType')}</Label>
                      <select
                        {...form.register('type')}
                        className="flex h-10 w-full rounded-md border border-white/10 bg-[#1F201C] px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#bf5a46]"
                      >
                        <option value="course">{t('creator.editor.typeCourse')}</option>
                        <option value="guide">{t('creator.editor.typeGuide')}</option>
                        <option value="pipeline">{t('creator.editor.typePipeline')}</option>
                        <option value="notes">{t('creator.editor.typeNotes')}</option>
                        <option value="research-note">{t('creator.editor.typeResearchNote')}</option>
                        <option value="hub">{t('creator.editor.typeHub')}</option>
                      </select>
                    </div>
                    <div className="grid gap-2">
                      <Label className="text-white/80">{t('creator.editor.fieldTopic')}</Label>
                      <Input {...form.register('topic')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]" />
                    </div>
                    <div className="grid gap-2">
                      <Label className="text-white/80">{t('creator.editor.fieldDifficulty')}</Label>
                      <select
                        {...form.register('difficulty')}
                        className="flex h-10 w-full rounded-md border border-white/10 bg-[#1F201C] px-3 py-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#bf5a46]"
                      >
                        <option value="beginner">{t('creator.editor.difficultyBeginner')}</option>
                        <option value="intermediate">{t('creator.editor.difficultyIntermediate')}</option>
                        <option value="advanced">{t('creator.editor.difficultyAdvanced')}</option>
                        <option value="all-levels">{t('creator.editor.difficultyAll')}</option>
                      </select>
                    </div>
                    <div className="grid gap-2">
                      <Label className="text-white/80">{t('creator.editor.fieldEstimatedTime')}</Label>
                      <Input {...form.register('estimatedTime')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]" placeholder={t('creator.editor.fieldEstimatedTimePlaceholder')} />
                    </div>
                    <div className="grid gap-2">
                      <Label className="text-white/80">{t('creator.editor.fieldLanguage')}</Label>
                      <Input {...form.register('language')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]" placeholder={t('creator.editor.fieldLanguagePlaceholder')} />
                    </div>
                    <div className="grid gap-2">
                      <Label className="text-white/80">{t('creator.editor.fieldAccent')}</Label>
                      <Input {...form.register('accent')} className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]" placeholder={t('creator.editor.fieldAccentPlaceholder')} />
                    </div>
                  </div>
                </div>
              </div>

              <div className={activeTab === 'outcomes' ? 'block' : 'hidden md:hidden'}>
                <SectionHeader title={t('creator.editor.tabOutcomes')} description={t('creator.editor.outcomesDescription')} />
                <div className="bg-[#282924] p-6 rounded-xl border border-white/10 space-y-4">
                  <OutcomesEditor form={form} />
                </div>
              </div>

              <div className={activeTab === 'curriculum' ? 'block' : 'hidden md:hidden'}>
                <SectionHeader title={t('creator.editor.tabCurriculum')} description={t('creator.editor.curriculumDescription')} />
                <div className="space-y-6">
                  <ModulesEditor form={form} courseSlug={slug || ''} />
                </div>
              </div>

            </form>
            <div className={activeTab === 'resources' ? 'block' : 'hidden'}>
              <SectionHeader title={t('creator.editor.tabResources')} description={t('creator.editor.resourcesDescription')} />
              <CourseResourcesEditor courseSlug={slug || ''} active={activeTab === 'resources'} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function SectionHeader({ title, description }: { title: string, description: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-2xl font-serif font-medium text-white mb-1">{title}</h2>
      <p className="text-white/50 text-sm">{description}</p>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
        active ? 'bg-[#282924] text-white border border-white/10' : 'text-white/50 hover:text-white hover:bg-white/5 border border-transparent'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function OutcomesEditor({ form }: { form: ReturnType<typeof useForm<CourseFormValues>> }) {
  const outcomes = form.watch('outcomes') || [];
  
  const addOutcome = () => {
    form.setValue('outcomes', [...outcomes, ''], { shouldDirty: true });
  };
  
  const removeOutcome = (index: number) => {
    const newOutcomes = [...outcomes];
    newOutcomes.splice(index, 1);
    form.setValue('outcomes', newOutcomes, { shouldDirty: true });
  };
  
  const updateOutcome = (index: number, value: string) => {
    const newOutcomes = [...outcomes];
    newOutcomes[index] = value;
    form.setValue('outcomes', newOutcomes, { shouldDirty: true });
  };

  return (
    <div className="space-y-4">
      {outcomes.map((outcome, index) => (
        <div key={index} className="flex items-start gap-2">
            <div className="mt-2 text-white/30"><GripVertical className="w-4 h-4" /></div>
          <Input 
            value={outcome} 
            onChange={(e) => updateOutcome(index, e.target.value)}
            className="bg-[#1F201C] border-white/10 text-white focus-visible:ring-[#bf5a46]"
            placeholder={t('creator.editor.outcomePlaceholder')}
          />
          <Button type="button" variant="ghost" size="icon" onClick={() => removeOutcome(index)} className="text-white/40 hover:text-destructive hover:bg-destructive/10" aria-label={t('creator.editor.removeOutcome', { n: index + 1 })}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      ))}
      <Button type="button" onClick={addOutcome} variant="outline" className="w-full bg-transparent border-dashed border-white/20 text-white/60 hover:text-white hover:bg-white/5">
        <Plus className="w-4 h-4 mr-2" /> {t('creator.editor.addOutcome')}
      </Button>
    </div>
  );
}

function ModulesEditor({ form, courseSlug }: { form: ReturnType<typeof useForm<CourseFormValues>>, courseSlug: string }) {
  const { fields: modules, append, remove, move } = useFieldArray({
    control: form.control,
    name: 'modules',
  });

  const addModule = () => {
    append({
      id: crypto.randomUUID(),
      title: t('creator.editor.newModuleTitle', { n: modules.length + 1 }),
      description: '',
      lessons: []
    });
  };

  return (
    <div className="space-y-6">
      {modules.map((mod, moduleIndex) => (
        <div key={mod.id} className="bg-[#282924] rounded-xl border border-white/10 overflow-hidden">
          <div className="bg-[#1F201C] p-4 border-b border-white/10 flex items-start gap-4 group">
            <div className="mt-1 flex flex-col">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={moduleIndex === 0}
                onClick={() => move(moduleIndex, moduleIndex - 1)}
                className="h-7 w-7 text-white/40 hover:text-white hover:bg-white/10"
                aria-label={t('creator.editor.moveModuleUp', { n: moduleIndex + 1 })}
              >
                <ChevronUp className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={moduleIndex === modules.length - 1}
                onClick={() => move(moduleIndex, moduleIndex + 1)}
                className="h-7 w-7 text-white/40 hover:text-white hover:bg-white/10"
                aria-label={t('creator.editor.moveModuleDown', { n: moduleIndex + 1 })}
              >
                <ChevronDown className="w-4 h-4" />
              </Button>
            </div>
            <div className="flex-1 space-y-3">
              <div className="flex justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => remove(moduleIndex)} className="h-9 text-white/50 hover:text-destructive hover:bg-destructive/10">
                  <Trash2 className="w-3.5 h-3.5 mr-1.5" /> {t('creator.editor.deleteModule')}
                </Button>
              </div>
              <Label htmlFor={`module-title-${mod.id}`} className="text-sm font-medium text-white">{t('creator.editor.moduleName')}</Label>
              <Input
                id={`module-title-${mod.id}`}
                {...form.register(`modules.${moduleIndex}.title`)}
                className="border-white/20 bg-[#282924] text-lg font-serif font-medium text-white focus-visible:ring-[#bf5a46]"
                placeholder={t('creator.editor.moduleNamePlaceholder')}
              />
              {form.formState.errors.modules?.[moduleIndex]?.title && (
                <p role="alert" className="text-xs text-red-300">{form.formState.errors.modules[moduleIndex]?.title?.message}</p>
              )}
              <Input
                {...form.register(`modules.${moduleIndex}.description`)}
                className="bg-transparent border-0 border-b border-transparent hover:border-white/10 focus-visible:border-[#bf5a46] focus-visible:ring-0 px-0 rounded-none text-sm text-white/60 h-auto py-1 shadow-none"
                placeholder={t('creator.editor.moduleDescriptionPlaceholder')}
              />
            </div>
          </div>
          <div className="p-4 bg-[#282924]">
            <LessonsEditor form={form} moduleIndex={moduleIndex} courseSlug={courseSlug} />
            {(form.watch('accessLevel') === 'free' || form.watch('accessLevel') === 'exclusive') && (
              <div className="mt-5 rounded-lg border border-[#bf5a46]/30 bg-[#bf5a46]/5 p-4 space-y-2">
                <Label htmlFor={`preview-lesson-${mod.id}`} className="text-sm font-medium text-white">
                  {t('creator.editor.previewLesson')}
                </Label>
                <p className="text-xs text-white/60">
                  {t('creator.editor.previewLessonHelp')}
                </p>
                <Controller
                  control={form.control}
                  name={`modules.${moduleIndex}.previewLessonSlug`}
                  render={({ field, fieldState }) => (
                    <>
                      <select
                        id={`preview-lesson-${mod.id}`}
                        name={field.name}
                        ref={field.ref}
                        value={field.value ?? ''}
                        onBlur={field.onBlur}
                        onChange={(event) => field.onChange(event.target.value || undefined)}
                        disabled={form.watch(`modules.${moduleIndex}.lessons`).length === 0}
                        aria-invalid={Boolean(fieldState.error)}
                        className="w-full min-h-10 rounded-md border border-white/20 bg-[#1F201C] px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#bf5a46] disabled:opacity-50"
                      >
                        <option value="">{t('creator.editor.chooseLesson')}</option>
                        {form.watch(`modules.${moduleIndex}.lessons`).map((lesson, index) => (
                          <option key={`${index}-${lesson.slug}`} value={lesson.slug}>
                            {lesson.title || t('creator.editor.lessonN', { n: index + 1 })}
                          </option>
                        ))}
                      </select>
                      {fieldState.error && <p role="alert" className="text-xs text-red-300">{fieldState.error.message}</p>}
                    </>
                  )}
                />
                {form.watch('accessLevel') === 'exclusive' && (
                  <Controller
                    control={form.control}
                    name={`modules.${moduleIndex}.isFree`}
                    render={({ field }) => (
                      <label htmlFor={`free-module-${mod.id}`} className="flex items-start gap-2 pt-2 text-sm text-white">
                        <input
                          id={`free-module-${mod.id}`}
                          type="checkbox"
                          name={field.name}
                          ref={field.ref}
                          checked={field.value === true}
                          onBlur={field.onBlur}
                          onChange={(event) => field.onChange(event.target.checked ? true : undefined)}
                          className="mt-0.5 h-4 w-4 accent-[#bf5a46]"
                        />
                        <span>
                          {t('creator.editor.freeModule')}
                          <span className="block text-xs text-white/60">
                            {t('creator.editor.freeModuleHelp')}
                          </span>
                        </span>
                      </label>
                    )}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      ))}
      <Button type="button" onClick={addModule} variant="outline" className="w-full h-14 bg-transparent border-dashed border-white/20 text-white/60 hover:text-white hover:bg-white/5 hover:border-white/40 transition-colors">
        <Plus className="w-5 h-5 mr-2" /> {t('creator.editor.addModule')}
      </Button>
    </div>
  );
}

const MAX_LESSON_VIDEO_SIZE = 100 * 1024 * 1024;
const LESSON_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function LessonVideoUpload({ courseSlug, lessonSlug }: { courseSlug: string; lessonSlug: string }) {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [hasVideo, setHasVideo] = useState<boolean | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoUrl = `/api/course-videos/${encodeURIComponent(courseSlug)}/${encodeURIComponent(lessonSlug)}`;

  useEffect(() => {
    let active = true;
    setHasVideo(null);
    fetch(videoUrl, { method: 'HEAD', credentials: 'include' })
      .then((response) => {
        if (active) setHasVideo(response.ok);
      })
      .catch(() => {
        if (active) setHasVideo(false);
      });
    return () => {
      active = false;
    };
  }, [videoUrl]);

  const upload = async (file?: File) => {
    if (!file) return;
    setError('');
    setStatus('');
    setProgress(0);

    if (!file.name.toLowerCase().endsWith('.mp4') && file.type !== 'video/mp4') {
      setError(t('creator.editor.video.chooseMp4'));
      return;
    }
    if (file.type && file.type !== 'video/mp4') {
      setError(t('creator.editor.video.wrongType'));
      return;
    }
    if (file.size > MAX_LESSON_VIDEO_SIZE) {
      setError(t('creator.editor.video.tooLarge'));
      return;
    }

    setIsUploading(true);
    setStatus(t('creator.editor.video.requesting'));
    try {
      const response = await fetch(
        `/api/creator/course-videos/${encodeURIComponent(courseSlug)}/${encodeURIComponent(lessonSlug)}/upload-url`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ size: file.size, contentType: 'video/mp4' }),
        },
      );
      const responseBody = await response.json().catch(() => null) as { uploadUrl?: unknown; error?: unknown } | null;
      if (!response.ok) {
        throw new Error(typeof responseBody?.error === 'string' ? responseBody.error : t('creator.editor.video.requestFailed', { status: response.status }));
      }
      if (typeof responseBody?.uploadUrl !== 'string' || !responseBody.uploadUrl) {
        throw new Error(t('creator.editor.video.invalidUrl'));
      }

      setStatus(t('creator.editor.video.uploading'));
      await new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('PUT', responseBody.uploadUrl as string);
        request.setRequestHeader('Content-Type', 'video/mp4');
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
        };
        request.onload = () => {
          if (request.status >= 200 && request.status < 300) resolve();
          else reject(new Error(t('creator.editor.video.uploadHttpError', { status: request.status })));
        };
        request.onerror = () => reject(new Error(t('creator.editor.video.networkError')));
        request.onabort = () => reject(new Error(t('creator.editor.video.aborted')));
        request.send(file);
      });

      setProgress(100);
      setStatus(t('creator.editor.video.verifying'));
      const verifyResponse = await fetch(videoUrl, { method: 'HEAD', credentials: 'include' });
      if (!verifyResponse.ok) {
        throw new Error(t('creator.editor.video.verifyFailed', { status: verifyResponse.status }));
      }
      setHasVideo(true);
      setStatus(t('creator.editor.video.done'));
    } catch (uploadError) {
      setStatus('');
      setError(uploadError instanceof Error ? uploadError.message : t('creator.editor.video.genericError'));
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-white/10 bg-[#1F201C] p-3">
      <Label className="text-xs text-white/70">{t('creator.editor.video.label')}</Label>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,.mp4"
          className="sr-only"
          disabled={isUploading}
          aria-label={t('creator.editor.video.pickAria')}
          onChange={(event) => void upload(event.currentTarget.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          className="border-white/15 bg-transparent text-white/80 hover:bg-white/5 hover:text-white"
        >
          <UploadCloud className="mr-2 h-4 w-4" />
          {isUploading ? t('creator.editor.video.uploadingShort') : t('creator.editor.video.pick')}
        </Button>
        <span className="text-xs text-white/40">{t('creator.editor.video.limits')}</span>
        {isUploading && <span className="text-xs text-white/60" role="status">{progress}%</span>}
      </div>
      {isUploading && (
        <progress className="h-1.5 w-full accent-[#bf5a46]" max={100} value={progress} aria-label={t('creator.editor.video.progressAria')} />
      )}
      {hasVideo && !isUploading && !status && (
        <p className="text-xs text-green-300" role="status">{t('creator.editor.video.available')}</p>
      )}
      {status && <p className="text-xs text-green-300" role="status">{status}</p>}
      {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
    </div>
  );
}

function LessonsEditor({ form, moduleIndex, courseSlug }: { form: ReturnType<typeof useForm<CourseFormValues>>, moduleIndex: number, courseSlug: string }) {
  const { fields: lessons, append, remove, move } = useFieldArray({
    control: form.control,
    name: `modules.${moduleIndex}.lessons`,
  });

  const addLesson = () => {
    append({
      slug: `lesson-${Date.now()}`,
      title: t('creator.editor.newLessonTitle'),
      duration: t('creator.editor.newLessonDuration'),
      summary: '',
      content: '',
      youtubeUrl: ''
    });
  };

  return (
    <div className="space-y-3">
      {lessons.length > 0 && <div className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">{t('creator.editor.lessonsHeading')}</div>}
      
      <Accordion type="multiple" className="space-y-3">
        {lessons.map((lesson, lessonIndex) => (
          <AccordionItem key={lesson.id} value={lesson.id} className="bg-[#1F201C] border border-white/10 rounded-lg overflow-hidden data-[state=open]:border-[#bf5a46]/30 transition-colors">
            <AccordionTrigger className="px-4 py-3 hover:no-underline hover:bg-white/5 [&[data-state=open]]:bg-white/5">
              <div className="flex items-center gap-3 text-left">
                <PlayCircle className="w-4 h-4 text-[#bf5a46]" />
                <span className="font-medium text-sm text-white/90">
                  {form.watch(`modules.${moduleIndex}.lessons.${lessonIndex}.title`) || t('creator.editor.untitledLesson')}
                </span>
                <span className="text-xs text-white/40 font-mono">
                  {form.watch(`modules.${moduleIndex}.lessons.${lessonIndex}.duration`)}
                </span>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-4 pb-4 pt-2 border-t border-white/10">
              <div className="space-y-4 pt-2">
                <div className="flex justify-end gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={lessonIndex === 0}
                    onClick={() => move(lessonIndex, lessonIndex - 1)}
                    className="h-7 w-7 text-white/50 hover:text-white hover:bg-white/10"
                    aria-label={t('creator.editor.moveLessonUp', { n: lessonIndex + 1 })}
                  >
                    <ChevronUp className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={lessonIndex === lessons.length - 1}
                    onClick={() => move(lessonIndex, lessonIndex + 1)}
                    className="h-7 w-7 text-white/50 hover:text-white hover:bg-white/10"
                    aria-label={t('creator.editor.moveLessonDown', { n: lessonIndex + 1 })}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => {
                    if (form.getValues(`modules.${moduleIndex}.previewLessonSlug`) === form.getValues(`modules.${moduleIndex}.lessons.${lessonIndex}.slug`)) {
                      form.setValue(`modules.${moduleIndex}.previewLessonSlug`, undefined, { shouldDirty: true });
                    }
                    remove(lessonIndex);
                  }} className="h-7 text-destructive hover:text-destructive hover:bg-destructive/10">
                    <Trash2 className="w-3.5 h-3.5 mr-1.5" /> {t('creator.editor.deleteLesson')}
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs text-white/60">{t('creator.editor.lessonTitle')}</Label>
                    <Input {...form.register(`modules.${moduleIndex}.lessons.${lessonIndex}.title`)} className="h-8 text-sm bg-[#282924] border-white/10 text-white focus-visible:ring-[#bf5a46]" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-white/60">{t('creator.editor.lessonSlug')}</Label>
                    <Controller
                      control={form.control}
                      name={`modules.${moduleIndex}.lessons.${lessonIndex}.slug`}
                      render={({ field }) => (
                        <Input
                          {...field}
                          onChange={(event) => {
                            const wasSelected = form.getValues(`modules.${moduleIndex}.previewLessonSlug`) === field.value;
                            field.onChange(event);
                            if (wasSelected) {
                              form.setValue(`modules.${moduleIndex}.previewLessonSlug`, event.target.value, { shouldDirty: true });
                            }
                          }}
                          className="h-8 text-sm bg-[#282924] border-white/10 text-white focus-visible:ring-[#bf5a46]"
                        />
                      )}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-white/60">{t('creator.editor.lessonDuration')}</Label>
                  <Input {...form.register(`modules.${moduleIndex}.lessons.${lessonIndex}.duration`)} className="h-8 text-sm bg-[#282924] border-white/10 text-white focus-visible:ring-[#bf5a46] w-1/3" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-white/60">{t('creator.editor.lessonSummary')}</Label>
                  <Textarea {...form.register(`modules.${moduleIndex}.lessons.${lessonIndex}.summary`)} className="text-sm bg-[#282924] border-white/10 text-white focus-visible:ring-[#bf5a46] min-h-[60px]" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-white/60">{t('creator.editor.lessonYoutube')}</Label>
                  <Input
                    {...form.register(`modules.${moduleIndex}.lessons.${lessonIndex}.youtubeUrl`)}
                    type="url"
                    inputMode="url"
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="h-8 text-sm bg-[#282924] border-white/10 text-white focus-visible:ring-[#bf5a46]"
                  />
                  <p className="text-xs text-white/40">
                    {t('creator.editor.lessonYoutubeHelp')}
                  </p>
                </div>
                {courseSlug && LESSON_SLUG_PATTERN.test(form.watch(`modules.${moduleIndex}.lessons.${lessonIndex}.slug`) ?? '') && (
                  <LessonVideoUpload
                    key={`${lesson.id}-${form.watch(`modules.${moduleIndex}.lessons.${lessonIndex}.slug`)}`}
                    courseSlug={courseSlug}
                    lessonSlug={form.watch(`modules.${moduleIndex}.lessons.${lessonIndex}.slug`)}
                  />
                )}
                <div className="space-y-2">
                  <Label className="text-xs text-white/60">{t('creator.editor.lessonContent')}</Label>
                  <Textarea {...form.register(`modules.${moduleIndex}.lessons.${lessonIndex}.content`)} className="text-sm font-mono bg-[#282924] border-white/10 text-white focus-visible:ring-[#bf5a46] min-h-[200px]" />
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      
      <Button type="button" onClick={addLesson} variant="ghost" size="sm" className="w-full mt-2 bg-white/5 border border-transparent text-white/60 hover:text-white hover:bg-white/10">
        <Plus className="w-4 h-4 mr-2" /> {t('creator.editor.addLesson')}
      </Button>
    </div>
  );
}