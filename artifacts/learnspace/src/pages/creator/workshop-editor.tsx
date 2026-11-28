import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Save, Trash2 } from 'lucide-react';
import {
  type WorkshopInput,
  getGetCreatorWorkshopQueryKey,
  getGetWorkshopQueryKey,
  getListCreatorWorkshopsQueryKey,
  getListWorkshopsQueryKey,
  useDeleteCreatorWorkshop,
  useGetCreatorWorkshop,
  useUpdateCreatorWorkshop,
} from '@workspace/api-client-react';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { site } from '@workspace/site-config';
import { t } from '@/i18n';

const emptyWorkshop: WorkshopInput = {
  slug: '',
  title: '',
  shortDescription: '',
  description: '',
  format: '',
  eventType: 'workshop',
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
};

function getErrorMessage(error: unknown) {
  if (typeof error === 'object' && error !== null && 'data' in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (data && typeof data.error === 'string') return data.error;
  }
  return t('creator.workshopEditor.genericError');
}

function toLocalDateTimeInput(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

export default function CreatorWorkshopEditor() {
  const { slug } = useParams<{ slug: string }>();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const workshopQuery = useGetCreatorWorkshop(slug ?? '', { query: { enabled: Boolean(slug), queryKey: getGetCreatorWorkshopQueryKey(slug ?? '') } });
  const updateWorkshop = useUpdateCreatorWorkshop();
  const deleteWorkshop = useDeleteCreatorWorkshop();
  const [workshop, setWorkshop] = useState<WorkshopInput>(emptyWorkshop);
  const [capacityInput, setCapacityInput] = useState('');
  const [scheduleDate, setScheduleDate] = useState('');

  useEffect(() => {
    if (!workshopQuery.data) return;
    const { standardPrice, discountedPrice, discountPercent, hasLearningPassDiscount, isPurchased, createdAt: _createdAt, updatedAt: _updatedAt, ...input } = workshopQuery.data;
    setWorkshop({ ...input, price: standardPrice });
    setCapacityInput(input.capacity !== null ? String(input.capacity) : '');
    if (input.scheduledAt) {
      setScheduleDate(toLocalDateTimeInput(input.scheduledAt));
    } else {
      setScheduleDate('');
    }
  }, [workshopQuery.data]);

  const change = <K extends keyof WorkshopInput>(key: K, value: WorkshopInput[K]) => setWorkshop((current) => ({ ...current, [key]: value }));

  const changeEventType = (eventType: 'workshop' | 'webinar') => {
    setWorkshop((current) => ({
      ...current,
      eventType,
      pricingType: eventType === 'webinar' ? 'free' : current.pricingType,
      accessType: eventType === 'webinar' ? 'free' : current.pricingType,
      price: eventType === 'webinar' ? 0 : current.price,
      capacity: eventType === 'webinar' ? null : current.capacity,
    }));
  };

  const buildPayload = (status = workshop.status): WorkshopInput => {
    let payload = {
      ...workshop,
      status,
      capacity: capacityInput.trim() === '' ? null : Number(capacityInput),
    };

    if (payload.eventType === 'webinar') {
      payload.pricingType = 'free';
      payload.price = 0;
      payload.capacity = null;
      if (!payload.accessType || payload.accessType === 'paid') {
         payload.accessType = 'free';
      }
    } else {
      payload.accessType = payload.pricingType === 'paid' ? 'paid' : 'free';
      if (payload.pricingType === 'free') {
         payload.price = 0;
      }
    }

    if (scheduleDate) {
       payload.scheduledAt = new Date(scheduleDate).toISOString();
    } else {
       payload.scheduledAt = null;
    }

    return payload;
  };

  const save = (status = workshop.status) => {
    if (!slug) return;
    const payload = buildPayload(status);
    updateWorkshop.mutate({ slug, data: payload }, {
      onSuccess: (saved) => {
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: getListCreatorWorkshopsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListWorkshopsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getGetWorkshopQueryKey(saved.slug) }),
        ]);
        const typeName = saved.eventType === 'webinar' ? t('creator.workshopEditor.typeWebinar') : t('creator.workshopEditor.typeWorkshop');
        toast({ title: saved.status === 'published' ? t('creator.workshopEditor.publishedTitle', { type: typeName }) : t('creator.workshopEditor.savedTitle'), description: saved.status === 'published' ? t('creator.workshopEditor.publishedBody', { type: typeName }) : t('creator.workshopEditor.savedBody') });
        if (saved.slug !== slug) setLocation(`/creator/workshops/${saved.slug}`);
      },
      onError: (error) => toast({ title: t('creator.workshopEditor.saveFailed'), description: getErrorMessage(error), variant: 'destructive' }),
    });
  };

  const remove = () => {
    if (!slug) return;
    deleteWorkshop.mutate({ slug }, {
      onSuccess: () => {
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: getListCreatorWorkshopsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListWorkshopsQueryKey() }),
        ]);
        setLocation('/creator/workshops');
      },
      onError: (error) => toast({ title: t('creator.workshopEditor.deleteFailed'), description: getErrorMessage(error), variant: 'destructive' }),
    });
  };

  if (workshopQuery.isLoading) return <div className="min-h-screen bg-[#1F201C] p-12 text-white/60">{t('creator.workshopEditor.loading')}</div>;
  if (workshopQuery.isError || !workshopQuery.data) return (
    <div className="min-h-screen bg-[#1F201C] p-12 text-white">
      <Link href="/creator/workshops" className="text-[#bf5a46]">{t('creator.workshopEditor.backToSessions')}</Link>
      <p className="mt-6">{t('creator.workshopEditor.unavailable')}</p>
    </div>
  );

  const publishing = workshop.status === 'published';
  const isPaid = workshop.pricingType === 'paid';
  const isWebinar = workshop.eventType === 'webinar';
  const typeName = isWebinar ? t('creator.workshopEditor.typeWebinar') : t('creator.workshopEditor.typeWorkshop');

  return (
    <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9]">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#1F201C]/90 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4">
          <Link href="/creator/workshops" className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"><ArrowLeft className="h-4 w-4" /> {t('creator.workshopEditor.allSessions')}</Link>
          <div className="flex items-center gap-2">
            {publishing && <Link href={`/${isWebinar ? 'webinars' : 'workshops'}/${workshop.slug}`}><Button variant="outline" size="sm" className="border-white/20 bg-transparent text-white hover:bg-white/10"><ExternalLink className="mr-2 h-4 w-4" />{t('creator.workshopEditor.openPublic')}</Button></Link>}
            <Button type="button" size="sm" onClick={() => save()} disabled={updateWorkshop.isPending} className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90" data-testid="button-save-draft"><Save className="mr-2 h-4 w-4" />{updateWorkshop.isPending ? t('creator.workshopEditor.saving') : t('creator.workshopEditor.save')}</Button>
          </div>
        </div>
      </header>
      <main className="container mx-auto max-w-7xl px-4 py-8 md:py-12">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <section className="rounded-2xl border border-white/10 bg-[#282924] p-5 md:p-8">
            <div className="grid gap-6 md:grid-cols-2">
              <Field label={t('creator.workshopEditor.fieldTitle')}><Input value={workshop.title} onChange={(event) => change('title', event.target.value)} className="border-white/15 bg-white/5 text-white" /></Field>
              <Field label={t('creator.workshopEditor.fieldSlug')}><Input value={workshop.slug} onChange={(event) => change('slug', event.target.value.toLowerCase().replace(/\s+/g, '-'))} className="border-white/15 bg-white/5 text-white" /></Field>
            </div>
            <div className="mt-6"><Field label={t('creator.workshopEditor.fieldSummary')}><Textarea value={workshop.shortDescription} onChange={(event) => change('shortDescription', event.target.value)} className="min-h-20 border-white/15 bg-white/5 text-white" placeholder={t('creator.workshopEditor.fieldSummaryPlaceholder', { type: typeName })} /></Field></div>
            <div className="mt-6"><Field label={t('creator.workshopEditor.fieldDescription')}><Textarea value={workshop.description} onChange={(event) => change('description', event.target.value)} className="min-h-40 border-white/15 bg-white/5 text-white" placeholder={t('creator.workshopEditor.fieldDescriptionPlaceholder')} /></Field></div>
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <Field label={t('creator.workshopEditor.fieldEventType')}>
                <Select value={workshop.eventType} onValueChange={changeEventType} disabled={publishing}>
                  <SelectTrigger className="border-white/15 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="workshop">{t('creator.workshopEditor.typeWorkshop')}</SelectItem>
                    {(site.sections.webinars || isWebinar) && <SelectItem value="webinar">{t('creator.workshopEditor.typeWebinar')}</SelectItem>}
                  </SelectContent>
                </Select>
                {publishing && <p className="text-xs text-white/45">{t('creator.workshopEditor.eventTypeLocked')}</p>}
              </Field>
              <Field label={t('creator.workshopEditor.fieldFormat')}><Input value={workshop.format} onChange={(event) => change('format', event.target.value)} placeholder={t('creator.workshopEditor.fieldFormatPlaceholder', { type: typeName })} className="border-white/15 bg-white/5 text-white" /></Field>
              {isWebinar ? (
                <>
                  <Field label={t('creator.workshopEditor.fieldHost')}><Input value={workshop.hostName || ''} onChange={(e) => change('hostName', e.target.value)} placeholder={t('creator.workshopEditor.fieldHostPlaceholder')} className="border-white/15 bg-white/5 text-white" /></Field>
                  <Field label={t('creator.workshopEditor.fieldSchedule')}><Input type="datetime-local" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} className="border-white/15 bg-white/5 text-white" /></Field>
                  <Field label={t('creator.workshopEditor.fieldMeetingUrl')}><Input type="url" value={workshop.meetingUrl || ''} onChange={(e) => change('meetingUrl', e.target.value)} placeholder="https://zoom.us/..." className="border-white/15 bg-white/5 text-white" /></Field>
                  <div className="md:col-span-2">
                    <Field label={t('creator.workshopEditor.fieldMeetingDetails')}><Textarea value={workshop.meetingDetails || ''} onChange={(e) => change('meetingDetails', e.target.value)} className="border-white/15 bg-white/5 text-white min-h-20" placeholder="Meeting ID: ...\nPasscode: ..." /></Field>
                  </div>
                </>
              ) : (
                <Field label={t('creator.workshopEditor.fieldCapacity')}><Input type="number" min={1} value={capacityInput} onChange={(event) => setCapacityInput(event.target.value)} placeholder={t('creator.workshopEditor.fieldCapacityPlaceholder')} className="border-white/15 bg-white/5 text-white" /></Field>
              )}
            </div>
            <div className="mt-6 grid gap-6 md:grid-cols-3">
              {isWebinar ? (
                <Field label={t('creator.workshopEditor.fieldAccess')}>
                  <Select value={workshop.accessType === 'paid' ? 'free' : workshop.accessType} onValueChange={(value: 'free' | 'member_only') => change('accessType', value)}>
                    <SelectTrigger className="border-white/15 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="free">{t('creator.workshopEditor.free')}</SelectItem>
                      <SelectItem value="member_only">{t('creator.workshopEditor.memberOnly')}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              ) : (
                <>
                  <Field label={t('creator.workshopEditor.fieldPricing')}>
                    <Select value={workshop.pricingType} onValueChange={(value: 'free' | 'paid') => change('pricingType', value)}>
                      <SelectTrigger className="border-white/15 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="free">{t('creator.workshopEditor.free')}</SelectItem>
                        <SelectItem value="paid">{t('creator.workshopEditor.paid')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t('creator.workshopEditor.fieldPrice', { currency: site.currency })}>
                    <Input type="number" min={0} step={1000} disabled={workshop.pricingType === 'free'} value={workshop.pricingType === 'paid' ? workshop.price : 0} onChange={(event) => change('price', Number(event.target.value))} className="border-white/15 bg-white/5 text-white disabled:opacity-50" />
                  </Field>
                </>
              )}
              <Field label={t('creator.workshopEditor.fieldAvailability')}>
                <Select value={workshop.availability} onValueChange={(value: 'available' | 'upcoming' | 'closed') => change('availability', value)}>
                  <SelectTrigger className="border-white/15 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="available">{t('creator.workshopEditor.available')}</SelectItem>
                    <SelectItem value="upcoming">{t('creator.workshopEditor.upcoming')}</SelectItem>
                    <SelectItem value="closed">{t('creator.workshopEditor.closed')}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {!isWebinar && isPaid && site.sections.learningPass && (
              <p className="mt-4 text-xs text-white/45">{t('creator.workshopEditor.passDiscountNote')}</p>
            )}
          </section>
          <aside className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-[#282924] p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/45">{t('creator.workshopEditor.status')}</p>
              <p className="mt-3 font-serif text-xl">{publishing ? t('creator.workshopEditor.published') : t('creator.workshopEditor.draft')}</p>
              <p className="mt-2 text-sm leading-relaxed text-white/60">{publishing ? t('creator.workshopEditor.publishedHelp', { type: typeName }) : t('creator.workshopEditor.draftHelp')}</p>
              <Button type="button" onClick={() => save(publishing ? 'draft' : 'published')} disabled={updateWorkshop.isPending} className="mt-5 w-full bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90" data-testid="button-publish">{publishing ? t('creator.workshopEditor.unpublish') : t('creator.workshopEditor.publish', { type: typeName })}</Button>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="w-full border-red-400/30 bg-transparent text-red-300 hover:bg-red-400/10 hover:text-red-200"><Trash2 className="mr-2 h-4 w-4" />{t('creator.workshopEditor.delete')}</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t('creator.workshopEditor.deleteConfirmTitle')}</AlertDialogTitle>
                  <AlertDialogDescription>{t('creator.workshopEditor.deleteConfirmBody')}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t('creator.workshopEditor.cancel')}</AlertDialogCancel>
                  <AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t('creator.workshopEditor.deleteConfirm')}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </aside>
        </div>
      </main>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-2"><Label className="text-white/80">{label}</Label>{children}</div>;
}
