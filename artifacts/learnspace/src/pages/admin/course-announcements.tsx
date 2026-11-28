import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, MailWarning, RefreshCw, ShieldAlert, X } from 'lucide-react';
import {
  getGetCreatorAccessQueryKey, getListAdminCourseAnnouncementsQueryKey, useGetCreatorAccess,
  useListAdminCourseAnnouncements, useRetryAdminCourseAnnouncement,
  type AnnouncementCourseSummary,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';
import { t, formatNumber, intlLocale } from '@/i18n';

function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status: unknown }).status) : undefined;
}

function timeLabel(value: string | null): string {
  if (!value) return t('admin.announcements.noTime');
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? t('admin.announcements.noTime') : new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

const n = (v: number) => formatNumber(v);

export default function AdminCourseAnnouncementsPage() {
  const queryClient = useQueryClient();
  const { isLoaded, userId } = useAuth();
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<AnnouncementCourseSummary | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => { document.title = t('admin.announcements.documentTitle', { site: site.name }); }, []);

  const access = useGetCreatorAccess({
    query: {
      enabled: isLoaded && Boolean(userId),
      queryKey: [...getGetCreatorAccessQueryKey(), userId],
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });
  const allowed = access.data?.isAdmin === true;
  const params = { page };
  const list = useListAdminCourseAnnouncements(params, {
    query: {
      enabled: allowed && Boolean(userId),
      queryKey: [...getListAdminCourseAnnouncementsQueryKey(params), userId],
      retry: false,
      refetchInterval: 30_000,
      staleTime: 0,
    },
  });
  const retry = useRetryAdminCourseAnnouncement();

  const lastUser = useRef(userId);
  useEffect(() => {
    if (lastUser.current !== userId) {
      lastUser.current = userId;
      setPage(1);
      setTarget(null);
      setFeedback(null);
      retry.reset();
    }
  }, [userId, retry]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !retry.isPending) setTarget(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, retry.isPending]);

  function confirmRetry() {
    if (!target || !allowed || !list.data?.sendingEnabled || retry.isPending) return;
    const course = target;
    const actorId = userId;
    retry.mutate({ courseId: course.courseId }, {
      onSuccess: (r) => {
        void queryClient.invalidateQueries({ queryKey: getListAdminCourseAnnouncementsQueryKey() });
        if (lastUser.current !== actorId) return;
        setFeedback({ kind: 'success', text: t('admin.announcements.retryResult', { title: course.title, sent: n(r.sent), suppressed: n(r.suppressed), failed: n(r.failed) }) + (r.sent + r.suppressed + r.failed === 0 ? t('admin.announcements.retryNothingProcessed') : '') });
        setTarget(null);
      },
      onError: (error) => {
        void queryClient.invalidateQueries({ queryKey: getListAdminCourseAnnouncementsQueryKey() });
        if (lastUser.current !== actorId) return;
        setTarget(null);
        setFeedback({ kind: 'error', text: statusOf(error) === 403 ? t('admin.announcements.retryForbidden') : t('admin.announcements.retryFailed') });
      },
    });
  }

  const data = list.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const accessError = access.isError && statusOf(access.error) !== 403;

  return (
    <div className="min-h-[100dvh] bg-[#1F201C] text-[#F3F2E9]">
      <header className="border-b border-white/10">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/creator" data-testid="link-creator-home" className="font-serif text-xl font-semibold tracking-tight hover:text-[#E5836D]">{site.name} <span className="text-[#E5836D]">{t('admin.announcements.brandSuffix')}</span></Link>
          <div className="flex items-center gap-5 text-xs text-[#B5B3A9] sm:text-sm">
            <Link href="/admin/users" data-testid="link-admin-users" className="hover:text-[#F3F2E9]">{t('admin.announcements.navUsers')}</Link>
            {allowed && <Link href="/admin/member-messages" data-testid="link-member-messages" className="hover:text-[#F3F2E9]">{t('admin.announcements.navMessages')}</Link>}
            <Link href="/creator" data-testid="link-creator-workspace" className="inline-flex items-center gap-2 hover:text-[#F3F2E9]"><ArrowLeft className="h-4 w-4" /> {t('admin.announcements.navWorkspace')}</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-9 sm:px-6 sm:pt-12">
        <div className="mb-9 flex flex-wrap items-end justify-between gap-5 border-b border-white/10 pb-9">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E5836D]">{t('admin.announcements.eyebrow')}</p>
            <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">{t('admin.announcements.title')}</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#A7A69C] sm:text-base">{t('admin.announcements.subtitle')}</p>
          </div>
          {allowed && (
            <button data-testid="button-refresh-announcements" type="button" disabled={list.isFetching} onClick={() => void list.refetch()} className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-[#C4C1B7] hover:bg-white/5 disabled:opacity-50">
              <RefreshCw className={`h-4 w-4 ${list.isFetching ? 'animate-spin' : ''}`} /> {t('admin.announcements.reload')}
            </button>
          )}
        </div>

        {!isLoaded || access.isLoading ? (
          <div aria-label={t('admin.announcements.checkingAccess')} className="space-y-4"><div className="h-24 animate-pulse rounded-2xl bg-[#282924]" /><div className="h-64 animate-pulse rounded-2xl bg-[#282924]" /></div>
        ) : access.isError || !allowed ? (
          <section className="max-w-xl rounded-2xl border border-[#BF5A46]/30 bg-[#282924] p-8" aria-labelledby="restricted-title">
            <ShieldAlert className="mb-5 h-8 w-8 text-[#E5836D]" />
            <h2 id="restricted-title" className="font-serif text-2xl">{accessError ? t('admin.announcements.accessCheckFailedTitle') : t('admin.announcements.restrictedTitle')}</h2>
            <p role="alert" className="mt-3 text-sm leading-relaxed text-[#C4C1B7]">{accessError ? t('admin.announcements.accessCheckFailedBody') : t('admin.announcements.restrictedBody', { site: site.name })}</p>
            {accessError && <button data-testid="button-retry-access" type="button" onClick={() => void access.refetch()} className="mt-6 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.announcements.retry')}</button>}
            <Link href="/creator" data-testid="link-return-creator" className="mt-6 inline-flex items-center gap-2 text-sm text-[#E5836D] hover:underline">{t('admin.announcements.backToWorkspace')} <ArrowRight className="h-4 w-4" /></Link>
          </section>
        ) : (
          <>
            <section aria-label={t('admin.announcements.legendAria')} className="mb-8 grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [t('admin.announcements.sent'), t('admin.announcements.sentHelp')],
                [t('admin.announcements.pending'), t('admin.announcements.pendingHelp')],
                [t('admin.announcements.suppressed'), t('admin.announcements.suppressedHelp')],
                [t('admin.announcements.failed'), t('admin.announcements.failedHelp')],
              ].map(([label, d]) => <div key={label} className="bg-[#282924] p-5"><p className="font-serif text-lg">{label}</p><p className="mt-1.5 text-xs leading-relaxed text-[#A7A69C]">{d}</p></div>)}
            </section>

            {data && !data.sendingEnabled && (
              <div role="status" data-testid="status-sending-disabled" className="mb-6 flex items-start gap-3 rounded-xl border border-[#EAC398]/30 bg-[#EAC398]/10 px-4 py-3 text-sm text-[#EAC398]">
                <MailWarning className="mt-0.5 h-4 w-4 shrink-0" /> {t('admin.announcements.sendingDisabled')}
              </div>
            )}
            {feedback && (
              <div role={feedback.kind === 'error' ? 'alert' : 'status'} data-testid="status-retry-feedback" className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${feedback.kind === 'success' ? 'border-[#46684F]/50 bg-[#46684F]/20 text-[#B8DABD]' : 'border-[#BF5A46]/40 bg-[#BF5A46]/10 text-[#F5B19F]'}`}>
                {feedback.kind === 'success' ? <Check className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{feedback.text}</span>
                <button type="button" data-testid="button-dismiss-feedback" aria-label={t('admin.announcements.dismiss')} onClick={() => setFeedback(null)} className="ml-auto"><X className="h-4 w-4" /></button>
              </div>
            )}

            {list.isLoading ? (
              <div aria-label={t('admin.announcements.loading')} className="space-y-4">{[1, 2, 3].map((k) => <div key={k} className="h-48 animate-pulse rounded-2xl bg-[#282924]" />)}</div>
            ) : list.isError ? (
              <div className="rounded-2xl border border-white/10 bg-[#282924] px-6 py-14 text-center">
                <ShieldAlert className="mx-auto mb-4 h-8 w-8 text-[#E5836D]" />
                <p role="alert" className="font-medium">{statusOf(list.error) === 403 ? t('admin.announcements.listForbidden') : t('admin.announcements.listFailed')}</p>
                <p className="mt-2 text-sm text-[#A7A69C]">{t('admin.announcements.listFailedHelp')}</p>
                <button data-testid="button-retry-list" type="button" onClick={() => void list.refetch()} className="mt-5 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.announcements.retry')}</button>
              </div>
            ) : !data?.courses.length ? (
              <div className="rounded-2xl border border-white/10 bg-[#282924] px-6 py-16 text-center">
                <MailWarning className="mx-auto mb-5 h-10 w-10 text-[#E5836D]" />
                <h2 className="font-serif text-xl">{t('admin.announcements.emptyTitle')}</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm text-[#A7A69C]">{t('admin.announcements.emptyBody')}</p>
              </div>
            ) : (
              <ul className="space-y-5">
                {data.courses.map((c) => {
                  const published = c.courseStatus === 'published';
                  const canRetry = data.sendingEnabled && published && c.retryable > 0 && !retry.isPending;
                  return (
                    <li key={c.courseId} data-testid={`card-announcement-${c.courseId}`} className="overflow-hidden rounded-2xl border border-white/10 bg-[#282924]">
                      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 p-5 sm:p-6">
                        <div className="min-w-0">
                          <h2 data-testid={`text-course-title-${c.courseId}`} className="font-serif text-xl">{c.title}</h2>
                          <p className="mt-1 text-xs text-[#A7A69C]">{c.slug} · {t('admin.announcements.firstPublished', { time: timeLabel(c.publishedAt) })} · <span className={published ? 'text-[#A8D9AD]' : 'text-[#EAC398]'}>{published ? t('admin.announcements.published') : t('admin.announcements.notPublished')}</span></p>
                        </div>
                        <button type="button" data-testid={`button-retry-${c.courseId}`} disabled={!canRetry} onClick={() => { setFeedback(null); setTarget(c); }} className="rounded-full bg-[#BF5A46] px-5 py-2 text-sm font-medium text-[#FFF8F2] hover:bg-[#A94C39] disabled:cursor-not-allowed disabled:opacity-35">
                          {t('admin.announcements.retryButton', { count: n(Math.min(c.retryable, 20)) })}
                        </button>
                      </div>
                      <dl className="grid grid-cols-2 divide-x divide-y divide-white/10 sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
                        {([['terkirim', t('admin.announcements.sent'), c.sent, 'text-[#B8DABD]'], ['tertunda', t('admin.announcements.pending'), c.pending, ''], ['dikecualikan', t('admin.announcements.suppressed'), c.suppressed, ''], ['gagal', t('admin.announcements.failed'), c.failed, 'text-[#F5B19F]'], ['dapat-dicoba-ulang', t('admin.announcements.retryable'), c.retryable, 'text-[#EAC398]'], ['diblokir', t('admin.announcements.blocked'), c.blocked, 'text-[#F5B19F]']] as const).map(([testKey, l, v, cls]) => (
                          <div key={testKey} className="p-4 sm:p-5"><dt className="text-[11px] uppercase tracking-[.14em] text-[#A7A69C]">{l}</dt><dd data-testid={`text-${testKey}-${c.courseId}`} className={`mt-1 font-serif text-2xl ${cls}`}>{n(v)}</dd></div>
                        ))}
                      </dl>
                      {(!canRetry || c.blocked > 0) && (
                        <p className="border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-[#A7A69C] sm:px-6">
                          {!data.sendingEnabled ? t('admin.announcements.retryOffSending') : !published ? t('admin.announcements.retryOffUnpublished') : c.retryable === 0 ? t('admin.announcements.nothingRetryable') : ''}
                          {c.blocked > 0 && t('admin.announcements.blockedNote', { count: n(c.blocked) })}
                        </p>
                      )}
                      <div className="border-t border-white/10 p-5 sm:p-6">
                        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.announcements.recentErrors')}</p>
                        {c.recentErrors.length === 0 ? <p className="text-sm text-[#A7A69C]">{t('admin.announcements.noErrors')}</p> : (
                          <ul className="divide-y divide-white/10 text-sm">
                            {c.recentErrors.slice(0, 5).map((e, i) => (
                              <li key={`${e.userId}-${i}`} data-testid={`row-error-${c.courseId}-${i}`} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                                <div className="min-w-0"><p className="break-words text-[#C4C1B7]">{e.message}</p><p className="mt-1 break-all font-mono text-[11px] text-[#85857D]">{t('admin.announcements.accountId', { id: e.userId })}</p></div>
                                <div className="shrink-0 sm:text-right"><p className="text-xs text-[#A7A69C]">{timeLabel(e.attemptedAt)}</p><span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] ${e.retryable ? 'bg-[#EAC398]/15 text-[#EAC398]' : 'bg-[#BF5A46]/15 text-[#F5B19F]'}`}>{e.retryable ? t('admin.announcements.retryable') : t('admin.announcements.blocked')}</span></div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {data && data.total > 0 && (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-xs text-[#A7A69C]">
                <span data-testid="text-announcements-total">{t('admin.announcements.coursesCount', { count: n(data.total) })}</span>
                <div className="flex items-center gap-3">
                  <button type="button" data-testid="button-previous-page" disabled={page <= 1 || list.isFetching} onClick={() => setPage(page - 1)} aria-label={t('admin.announcements.previousPage')} className="rounded-lg border border-white/15 p-2 text-[#F3F2E9] hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"><ChevronLeft className="h-4 w-4" /></button>
                  <span data-testid="text-current-page">{t('admin.announcements.pageOf', { page: data.page, total: totalPages })}</span>
                  <button type="button" data-testid="button-next-page" disabled={page >= totalPages || list.isFetching} onClick={() => setPage(page + 1)} aria-label={t('admin.announcements.nextPage')} className="rounded-lg border border-white/15 p-2 text-[#F3F2E9] hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"><ChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
            )}
            <p className="mt-6 text-xs text-[#85857D]">{t('admin.announcements.autoRefresh')}</p>
          </>
        )}
      </main>

      {target && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#11120F]/80 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !retry.isPending) setTarget(null); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="retry-title" aria-describedby="retry-desc" className="w-full max-w-md rounded-2xl border border-white/15 bg-[#282924] p-6 shadow-2xl sm:p-8">
            <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-[#BF5A46]/15 text-[#E5836D]"><MailWarning className="h-5 w-5" /></span>
            <h2 id="retry-title" className="font-serif text-2xl">{t('admin.announcements.confirmTitle')}</h2>
            <div id="retry-desc" className="mt-3 space-y-2 text-sm leading-relaxed text-[#C4C1B7]">
              <p>{t('admin.announcements.confirmBody1', { title: target.title })}</p>
              <p>{t('admin.announcements.confirmBody2')}</p>
            </div>
            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button data-testid="button-cancel-retry" type="button" disabled={retry.isPending} onClick={() => setTarget(null)} className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:bg-white/10 disabled:opacity-50">{t('admin.announcements.cancel')}</button>
              <button data-testid="button-confirm-retry" type="button" autoFocus disabled={retry.isPending} onClick={confirmRetry} className="rounded-full bg-[#BF5A46] px-5 py-2.5 text-sm font-medium text-[#FFF8F2] hover:bg-[#A94C39] disabled:opacity-50">{retry.isPending ? t('admin.announcements.processing') : t('admin.announcements.confirmSubmit')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
