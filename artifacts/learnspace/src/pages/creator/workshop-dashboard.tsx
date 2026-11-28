import { useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus, ArrowLeft, Users } from 'lucide-react';
import {
  getListCreatorWorkshopsQueryKey,
  useCreateCreatorWorkshop,
  useListCreatorWorkshops,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { toast } from '@/hooks/use-toast';
import { useProgress } from '@/hooks/use-progress';
import { formatIDR, getWebinarAccessLabel, getWorkshopAvailabilityLabel, getWorkshopPricingLabel } from '@/lib/workshop-labels';
import { t, formatDate as formatLocaleDate } from '@/i18n';

function formatDate(value: string) {
  return formatLocaleDate(value, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function CreatorWorkshopDashboard() {
  const { isAuthLoading, isAuthenticated } = useProgress();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const workshopsQuery = useListCreatorWorkshops({ query: { enabled: isAuthenticated && !isAuthLoading, queryKey: getListCreatorWorkshopsQueryKey() } });
  const createWorkshop = useCreateCreatorWorkshop();

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) setLocation('/sign-in?returnTo=/creator/workshops');
  }, [isAuthLoading, isAuthenticated, setLocation]);

  const createDraft = (eventType: 'workshop' | 'webinar') => {
    const slug = `${eventType}-${Date.now()}`;
    createWorkshop.mutate({
      data: {
        slug,
        title: eventType === 'workshop' ? t('creator.workshops.untitledWorkshop') : t('creator.workshops.untitledWebinar'),
        shortDescription: t('creator.workshops.defaultSummary'),
        description: t('creator.workshops.defaultDescription'),
        format: eventType === 'workshop' ? t('creator.workshops.defaultWorkshopFormat') : t('creator.workshops.defaultWebinarFormat'),
        eventType,
        pricingType: 'free',
        accessType: 'free',
        price: 0,
        availability: 'upcoming',
        capacity: null,
        scheduledAt: null,
        hostName: null,
        meetingUrl: null,
        meetingDetails: null,
        status: 'draft',
      },
    }, {
      onSuccess: (workshop) => {
        void queryClient.invalidateQueries({ queryKey: getListCreatorWorkshopsQueryKey() });
        setLocation(`/creator/workshops/${workshop.slug}`);
      },
      onError: () => toast({ title: t('creator.workshops.createFailedTitle'), description: t('creator.workshops.createFailedBody'), variant: 'destructive' }),
    });
  };

  return (
    <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9]">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#1F201C]/90 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/creator" className="font-serif text-xl font-semibold tracking-tight">{site.name} <span className="text-[#bf5a46]">{t('creator.workshops.brandSuffix')}</span></Link>
          <div className="flex items-center gap-3">
            <Link href="/workshops"><Button variant="outline" size="sm" className="border-white/20 bg-transparent text-white hover:bg-white/10">{t('creator.workshops.viewPublic')}</Button></Link>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button disabled={createWorkshop.isPending} size="sm" className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90" data-testid="button-create-event">
                  {createWorkshop.isPending ? t('creator.workshops.creating') : <><Plus className="mr-2 h-4 w-4" />{t('creator.workshops.newSession')}</>}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-[#282924] border-white/10 text-white">
                <DropdownMenuItem onClick={() => createDraft('workshop')} className="hover:bg-white/10 focus:bg-white/10 cursor-pointer" data-testid="button-create-workshop">{t('creator.workshops.newWorkshop')}</DropdownMenuItem>
                {site.sections.webinars && <DropdownMenuItem onClick={() => createDraft('webinar')} className="hover:bg-white/10 focus:bg-white/10 cursor-pointer" data-testid="button-create-webinar">{t('creator.workshops.newWebinar')}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      <main className="container mx-auto max-w-6xl px-4 py-12">
        <Link href="/creator" className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white"><ArrowLeft className="h-4 w-4" /> {t('creator.workshops.backToCollection')}</Link>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#bf5a46]">{t('creator.workshops.eyebrow')}</p>
            <h1 className="mt-2 font-serif text-4xl">{t('creator.workshops.title')}</h1>
            <p className="mt-3 max-w-xl text-white/60 text-pretty">{t('creator.workshops.subtitle')}</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={createWorkshop.isPending} className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90" data-testid="button-create-event-main">
                {createWorkshop.isPending ? t('creator.workshops.creating') : <><Plus className="mr-2 h-4 w-4" />{t('creator.workshops.newSession')}</>}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-[#282924] border-white/10 text-white">
              <DropdownMenuItem onClick={() => createDraft('workshop')} className="hover:bg-white/10 focus:bg-white/10 cursor-pointer">{t('creator.workshops.newWorkshop')}</DropdownMenuItem>
              {site.sections.webinars && <DropdownMenuItem onClick={() => createDraft('webinar')} className="hover:bg-white/10 focus:bg-white/10 cursor-pointer">{t('creator.workshops.newWebinar')}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {workshopsQuery.isLoading ? (
          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => <div key={i} className="h-48 animate-pulse rounded-xl bg-white/10" />)}
          </div>
        ) : workshopsQuery.isError ? (
          <div className="mt-10 rounded-xl border border-red-400/30 bg-red-400/10 p-8 text-center text-red-100">{t('creator.workshops.loadFailed')}</div>
        ) : workshopsQuery.data?.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-white/15 p-14 text-center">
            <CalendarClock className="mx-auto h-11 w-11 text-white/30" />
            <h2 className="mt-5 font-serif text-2xl">{t('creator.workshops.emptyTitle')}</h2>
            <p className="mt-2 text-white/60">{t('creator.workshops.emptyBody')}</p>
          </div>
        ) : (
          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {workshopsQuery.data?.map((workshop) => (
              <Link key={workshop.slug} href={`/creator/workshops/${workshop.slug}`} className="group rounded-xl border border-white/10 bg-[#282924] p-6 transition hover:border-white/20 hover:bg-[#2F302A]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge className={workshop.status === 'published' ? 'border border-[#407B54]/30 bg-[#407B54]/20 text-[#6CC38A]' : 'border-0 bg-white/10 text-white/80'}>
                      {workshop.status === 'published' ? t('creator.workshops.published') : t('creator.workshops.draft')}
                    </Badge>
                    <Badge variant="outline" className="border-white/10 text-white/60 bg-white/5">
                      {workshop.eventType === 'webinar' ? t('creator.workshops.typeWebinar') : t('creator.workshops.typeWorkshop')}
                    </Badge>
                  </div>
                  {workshop.eventType === 'webinar' ? (
                     <Badge variant="outline" className={workshop.accessType === 'member_only' ? 'border-primary/30 text-primary bg-primary/10' : 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'}>
                       {getWebinarAccessLabel(workshop.accessType)}
                     </Badge>
                  ) : (
                     <Badge variant="outline" className={workshop.pricingType === 'paid' ? 'border-purple-500/30 text-purple-400 bg-purple-500/10' : 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'}>
                       {getWorkshopPricingLabel(workshop.pricingType)}
                     </Badge>
                  )}
                </div>
                <h2 className="mt-5 font-serif text-xl text-white transition-colors group-hover:text-[#bf5a46] text-balance">{workshop.title}</h2>
                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-white/60">{workshop.shortDescription || t('creator.workshops.noSummary')}</p>
                <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4 text-xs text-white/40">
                  <span>{workshop.eventType === 'webinar' ? getWebinarAccessLabel(workshop.accessType) : (workshop.standardPrice === 0 ? t('creator.workshops.free') : formatIDR(workshop.standardPrice))}</span>
                  <span>{getWorkshopAvailabilityLabel(workshop.availability)}</span>
                </div>
                {workshop.eventType === 'webinar' && (
                  <div className="mt-3 flex items-center gap-2 text-sm text-white/60" data-testid={`text-webinar-attendee-count-${workshop.slug}`}>
                    <Users className="h-4 w-4" />
                    <span>{t('creator.workshops.reservations', { count: workshop.attendeeCount })}</span>
                  </div>
                )}
                <div className="mt-2 text-xs text-white/40">{t('creator.workshops.updated', { date: formatDate(workshop.updatedAt) })}</div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
