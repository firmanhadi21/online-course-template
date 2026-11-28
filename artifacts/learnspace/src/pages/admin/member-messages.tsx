import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import { ArrowLeft, ArrowRight, Check, MailWarning, RefreshCw, Send, ShieldAlert, Users, X } from 'lucide-react';
import {
  getGetCreatorAccessQueryKey, getListMemberMessagesQueryKey, useGetCreatorAccess,
  useListMemberMessages, useSendMemberMessage, useSendMemberMessageTest,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';
import { t, formatNumber, intlLocale } from '@/i18n';

const MAX_SUBJECT = 200;
const MAX_BODY = 20000;

type Payload = { requestId: string; subject: string; body: string };

function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status: unknown }).status) : undefined;
}
function timeLabel(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? t('admin.messages.noTime') : new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}
const n = (v: number) => formatNumber(v);
const uuid = () => crypto.randomUUID();
const draftKey = (u: string) => `member-message:draft:${u}`;
const pendingKey = (u: string) => `member-message:pending:${u}`;

function readJson(key: string): Partial<Payload> | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}
function writeJson(key: string, value: unknown) {
  try { window.sessionStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function removeKey(key: string) {
  try { window.sessionStorage.removeItem(key); } catch { /* ignore */ }
}
function validPayload(v: Partial<Payload> | null): Payload | null {
  if (!v || typeof v.requestId !== 'string' || typeof v.subject !== 'string' || typeof v.body !== 'string') return null;
  if (!/^[0-9a-fA-F-]{36}$/.test(v.requestId)) return null;
  return { requestId: v.requestId, subject: v.subject, body: v.body };
}

export default function AdminMemberMessagesPage() {
  const queryClient = useQueryClient();
  const { isLoaded, userId } = useAuth();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [requestId, setRequestId] = useState<string>(uuid);
  const [pending, setPending] = useState<Payload | null>(null);
  const [hydratedFor, setHydratedFor] = useState<string | null | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  const [touched, setTouched] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => { document.title = t('admin.messages.documentTitle', { site: site.name }); }, []);

  const access = useGetCreatorAccess({
    query: { enabled: isLoaded && Boolean(userId), queryKey: [...getGetCreatorAccessQueryKey(), userId], staleTime: 0, refetchOnMount: 'always' },
  });
  const allowed = access.data?.isAdmin === true;
  const list = useListMemberMessages({
    query: {
      enabled: allowed && Boolean(userId),
      queryKey: [...getListMemberMessagesQueryKey(), userId],
      retry: false, refetchInterval: 30_000, staleTime: 0,
    },
  });
  const send = useSendMemberMessage();
  const testSend = useSendMemberMessageTest();
  const resetSend = send.reset;
  const resetTestSend = testSend.reset;

  const lastUser = useRef(userId);
  useEffect(() => {
    lastUser.current = userId;
    setConfirming(false); setFeedback(null); setTouched(false); resetSend(); resetTestSend();
    if (!isLoaded || !userId) {
      setSubject(''); setBody(''); setRequestId(uuid()); setPending(null); setHydratedFor(undefined);
      return;
    }
    const p = validPayload(readJson(pendingKey(userId)));
    const d = validPayload(readJson(draftKey(userId)));
    setPending(p);
    setSubject(d?.subject ?? ''); setBody(d?.body ?? ''); setRequestId(d?.requestId ?? uuid());
    setHydratedFor(userId);
  }, [userId, isLoaded, resetSend, resetTestSend]);

  const ready = Boolean(userId) && hydratedFor === userId;
  useEffect(() => {
    if (!ready || !userId) return;
    if (!subject && !body) removeKey(draftKey(userId));
    else writeJson(draftKey(userId), { requestId, subject, body });
  }, [ready, userId, subject, body, requestId]);

  useEffect(() => {
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !send.isPending) setConfirming(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirming, send.isPending]);

  const data = list.data;
  const trimmedSubject = subject.trim();
  const trimmedBody = body.trim();
  const subjectError = !trimmedSubject ? t('admin.messages.subjectRequired') : /[\r\n]/.test(trimmedSubject) ? t('admin.messages.subjectOneLine') : subject.length > MAX_SUBJECT ? t('admin.messages.subjectTooLong', { max: MAX_SUBJECT }) : '';
  const bodyError = !trimmedBody ? t('admin.messages.bodyRequired') : body.length > MAX_BODY ? t('admin.messages.bodyTooLong', { max: n(MAX_BODY) }) : '';
  const invalid = Boolean(subjectError || bodyError);
  const canTest = allowed && ready && Boolean(data?.sendingEnabled) && !send.isPending && !testSend.isPending;
  const canSend = canTest && (data?.audienceCount ?? 0) > 0;

  function submitTest() {
    setTouched(true);
    if (!userId || !canTest || invalid) return;
    const actor = userId;
    setFeedback(null);
    testSend.mutate({ data: { subject, body } }, {
      onSuccess: (receipt) => {
        if (lastUser.current !== actor) return;
        setFeedback({ kind: 'success', text: t('admin.messages.testAccepted', { email: receipt.recipientEmail }) });
      },
      onError: (error) => {
        if (lastUser.current !== actor) return;
        const status = statusOf(error);
        setFeedback({ kind: 'error', text: status === 403
          ? t('admin.messages.testForbidden')
          : status === 503 ? t('admin.messages.testUnavailable')
          : status === 400 ? t('admin.messages.testInvalid')
          : t('admin.messages.testUncertain') });
      },
    });
  }

  // Content edits always mint a new request id; retries reuse the stored one.
  function edit(nextSubject: string, nextBody: string) {
    setSubject(nextSubject); setBody(nextBody); setRequestId(uuid());
  }

  function submit(payload: Payload) {
    if (!userId || !canSend) return;
    const actor = userId;
    if (!writeJson(pendingKey(actor), payload)) {
      setConfirming(false);
      setFeedback({ kind: 'error', text: t('admin.messages.storageUnavailable') });
      return;
    }
    setPending(payload);
    setFeedback(null);
    send.mutate({ data: payload }, {
      onSuccess: (r) => {
        removeKey(pendingKey(actor)); removeKey(draftKey(actor));
        void queryClient.invalidateQueries({ queryKey: getListMemberMessagesQueryKey() });
        if (lastUser.current !== actor) return;
        setPending(null); setConfirming(false); setSubject(''); setBody(''); setRequestId(uuid()); setTouched(false);
        setFeedback({ kind: 'success', text: t('admin.messages.queued', { count: n(r.recipients) }) });
      },
      onError: (error) => {
        const s = statusOf(error);
        const definite = s !== undefined && [400, 401, 403, 404, 413, 422].includes(s);
        if (definite) removeKey(pendingKey(actor));
        void queryClient.invalidateQueries({ queryKey: getListMemberMessagesQueryKey() });
        if (lastUser.current !== actor) return;
        setConfirming(false);
        if (definite) setPending(null);
        setFeedback({
          kind: 'error',
          text: s === 403 ? t('admin.messages.sendForbidden')
            : definite ? t('admin.messages.sendRejected')
            : t('admin.messages.sendUncertain'),
        });
      },
    });
  }

  function discardPending() {
    if (!userId || send.isPending) return;
    removeKey(pendingKey(userId)); setPending(null); setFeedback(null);
  }

  const accessError = access.isError && statusOf(access.error) !== 403;
  const counters = (m: NonNullable<typeof data>['items'][number]) => [
    [t('admin.messages.counterSent'), m.sent, 'text-[#B8DABD]', t('admin.messages.counterSentHint')],
    [t('admin.messages.counterPending'), m.pending, '', t('admin.messages.counterPendingHint')],
    [t('admin.messages.counterSuppressed'), m.suppressed, '', t('admin.messages.counterSuppressedHint')],
    [t('admin.messages.counterFailed'), m.failed, 'text-[#EAC398]', t('admin.messages.counterFailedHint')],
    [t('admin.messages.counterBlocked'), m.blocked, 'text-[#F5B19F]', t('admin.messages.counterBlockedHint')],
  ] as const;

  return (
    <div className="min-h-[100dvh] bg-[#1F201C] text-[#F3F2E9]">
      <header className="border-b border-white/10">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/creator" data-testid="link-creator-home" className="font-serif text-xl font-semibold tracking-tight hover:text-[#E5836D]">{site.name} <span className="text-[#E5836D]">{t('admin.messages.brandSuffix')}</span></Link>
          <div className="flex items-center gap-4 text-xs text-[#B5B3A9] sm:gap-5 sm:text-sm">
            <Link href="/admin/users" data-testid="link-admin-users" className="hover:text-[#F3F2E9]">{t('admin.messages.navUsers')}</Link>
            <Link href="/admin/course-announcements" data-testid="link-course-announcements" className="hover:text-[#F3F2E9]">{t('admin.messages.navAnnouncements')}</Link>
            <Link href="/creator" data-testid="link-creator-workspace" className="inline-flex items-center gap-2 hover:text-[#F3F2E9]"><ArrowLeft className="h-4 w-4" /> {t('admin.messages.navWorkspace')}</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-9 sm:px-6 sm:pt-12">
        <div className="mb-9 flex flex-wrap items-end justify-between gap-5 border-b border-white/10 pb-9">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E5836D]">{t('admin.messages.eyebrow')}</p>
            <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">{t('admin.messages.title')}</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#A7A69C] sm:text-base">{t('admin.messages.subtitle')}</p>
          </div>
          {allowed && (
            <button data-testid="button-refresh-messages" type="button" disabled={list.isFetching} onClick={() => void list.refetch()} className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-[#C4C1B7] hover:bg-white/5 disabled:opacity-50">
              <RefreshCw className={`h-4 w-4 ${list.isFetching ? 'animate-spin' : ''}`} /> {t('admin.messages.reload')}
            </button>
          )}
        </div>

        {!isLoaded || access.isLoading ? (
          <div aria-label={t('admin.messages.checkingAccess')} className="space-y-4"><div className="h-24 animate-pulse rounded-2xl bg-[#282924]" /><div className="h-64 animate-pulse rounded-2xl bg-[#282924]" /></div>
        ) : access.isError || !allowed ? (
          <section className="max-w-xl rounded-2xl border border-[#BF5A46]/30 bg-[#282924] p-8" aria-labelledby="restricted-title">
            <ShieldAlert className="mb-5 h-8 w-8 text-[#E5836D]" />
            <h2 id="restricted-title" className="font-serif text-2xl">{accessError ? t('admin.messages.accessCheckFailedTitle') : t('admin.messages.restrictedTitle')}</h2>
            <p role="alert" className="mt-3 text-sm leading-relaxed text-[#C4C1B7]">{accessError ? t('admin.messages.accessCheckFailedBody') : t('admin.messages.restrictedBody', { site: site.name })}</p>
            {accessError && <button data-testid="button-retry-access" type="button" onClick={() => void access.refetch()} className="mt-6 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.messages.retry')}</button>}
            <Link href="/creator" data-testid="link-return-creator" className="mt-6 inline-flex items-center gap-2 text-sm text-[#E5836D] hover:underline">{t('admin.messages.backToWorkspace')} <ArrowRight className="h-4 w-4" /></Link>
          </section>
        ) : (
          <>
            {data && !data.sendingEnabled && (
              <div role="status" data-testid="status-sending-disabled" className="mb-6 flex items-start gap-3 rounded-xl border border-[#EAC398]/30 bg-[#EAC398]/10 px-4 py-3 text-sm text-[#EAC398]">
                <MailWarning className="mt-0.5 h-4 w-4 shrink-0" /> {t('admin.messages.sendingDisabled')}
              </div>
            )}
            {feedback && (
              <div role={feedback.kind === 'error' ? 'alert' : 'status'} data-testid="status-send-feedback" className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${feedback.kind === 'success' ? 'border-[#46684F]/50 bg-[#46684F]/20 text-[#B8DABD]' : 'border-[#BF5A46]/40 bg-[#BF5A46]/10 text-[#F5B19F]'}`}>
                {feedback.kind === 'success' ? <Check className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{feedback.text}</span>
                <button type="button" data-testid="button-dismiss-feedback" aria-label={t('admin.messages.dismiss')} onClick={() => setFeedback(null)} className="ml-auto"><X className="h-4 w-4" /></button>
              </div>
            )}

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,.9fr)]">
              <section aria-labelledby="composer-title" className="min-w-0 rounded-2xl border border-white/10 bg-[#282924]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-5 sm:px-6">
                  <div><p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.messages.composeEyebrow')}</p><h2 id="composer-title" className="mt-1 font-serif text-xl">{t('admin.messages.composeTitle')}</h2></div>
                  <div data-testid="text-audience-count" className="flex items-center gap-2 rounded-full border border-white/10 bg-[#1F201C] px-3 py-1.5 text-xs text-[#C4C1B7]">
                    <Users className="h-4 w-4 text-[#EAC398]" />
                    {list.isLoading ? t('admin.messages.counting') : data ? t('admin.messages.audienceCount', { count: n(data.audienceCount) }) : t('admin.messages.countUnavailable')}
                  </div>
                </div>

                {pending ? (
                  <div className="space-y-5 p-5 sm:p-6" data-testid="panel-pending-payload">
                    <div role="alert" className="rounded-xl border border-[#EAC398]/30 bg-[#EAC398]/10 p-4 text-sm leading-relaxed text-[#EAC398]">
                      {t('admin.messages.pendingNotice')}
                    </div>
                    <div><p className="text-xs uppercase tracking-[.14em] text-[#A7A69C]">{t('admin.messages.subject')}</p><p className="mt-1 break-words font-medium">{pending.subject}</p></div>
                    <div><p className="text-xs uppercase tracking-[.14em] text-[#A7A69C]">{t('admin.messages.message')}</p><pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#1F201C] p-4 font-sans text-sm text-[#C4C1B7]">{pending.body}</pre></div>
                    <p className="break-all font-mono text-[11px] text-[#85857D]">{t('admin.messages.requestId', { id: pending.requestId })}</p>
                    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                      <button type="button" data-testid="button-discard-pending" disabled={send.isPending} onClick={discardPending} className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:bg-white/10 disabled:opacity-50">{t('admin.messages.discardPending')}</button>
                      <button type="button" data-testid="button-retry-pending" disabled={!canSend} onClick={() => submit(pending)} className="inline-flex items-center justify-center gap-2 rounded-full bg-[#BF5A46] px-5 py-2.5 text-sm font-medium text-[#FFF8F2] hover:bg-[#A94C39] disabled:cursor-not-allowed disabled:opacity-40">
                        <Send className="h-4 w-4" /> {send.isPending ? t('admin.messages.sending') : t('admin.messages.safeResend')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <form className="space-y-5 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (!invalid) setConfirming(true); }} noValidate>
                    <div>
                      <label htmlFor="msg-subject" className="mb-2 flex justify-between text-xs font-medium uppercase tracking-[0.15em] text-[#A7A69C]"><span>{t('admin.messages.subject')}</span><span className={subject.length > MAX_SUBJECT ? 'text-[#F5B19F]' : ''}>{subject.length}/{MAX_SUBJECT}</span></label>
                      <input id="msg-subject" data-testid="input-message-subject" value={subject} onChange={(e) => edit(e.target.value, body)} className="w-full rounded-xl border border-white/15 bg-[#1F201C] px-4 py-3 text-sm outline-none focus:border-[#E5836D] placeholder:text-[#85857D]" placeholder={t('admin.messages.subjectPlaceholder')} />
                      {touched && subjectError && <p role="alert" className="mt-1.5 text-xs text-[#F5B19F]">{subjectError}</p>}
                    </div>
                    <div>
                      <label htmlFor="msg-body" className="mb-2 flex justify-between text-xs font-medium uppercase tracking-[0.15em] text-[#A7A69C]"><span>{t('admin.messages.bodyLabel')}</span><span className={body.length > MAX_BODY ? 'text-[#F5B19F]' : ''}>{n(body.length)}/{n(MAX_BODY)}</span></label>
                      <textarea id="msg-body" data-testid="input-message-body" rows={12} value={body} onChange={(e) => edit(subject, e.target.value)} className="w-full resize-y rounded-xl border border-white/15 bg-[#1F201C] px-4 py-3 text-sm leading-relaxed outline-none focus:border-[#E5836D] placeholder:text-[#85857D]" placeholder={t('admin.messages.bodyPlaceholder')} />
                      {touched && bodyError && <p role="alert" className="mt-1.5 text-xs text-[#F5B19F]">{bodyError}</p>}
                    </div>
                    <p className="text-xs leading-relaxed text-[#A7A69C]">{t('admin.messages.audienceNote')}</p>
                    {data && data.audienceCount === 0 && <p data-testid="status-no-recipients" className="text-sm text-[#EAC398]">{t('admin.messages.noRecipients')}</p>}
                    <div className="rounded-xl border border-white/10 bg-[#1F201C] p-4 text-xs leading-relaxed text-[#C4C1B7]" data-testid="text-test-send-scope">
                      {t('admin.messages.testScope')}
                    </div>
                    <div className="flex flex-wrap justify-end gap-3">
                      <button type="button" data-testid="button-test-message" disabled={!canTest || invalid} onClick={submitTest} className="inline-flex items-center gap-2 rounded-full border border-white/20 px-5 py-2.5 text-sm hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40">
                        <Send className="h-4 w-4" /> {testSend.isPending ? t('admin.messages.testSending') : t('admin.messages.testSend')}
                      </button>
                      <button type="submit" data-testid="button-review-message" disabled={!canSend} className="inline-flex items-center gap-2 rounded-full bg-[#BF5A46] px-6 py-2.5 text-sm font-medium text-[#FFF8F2] hover:bg-[#A94C39] disabled:cursor-not-allowed disabled:opacity-40">
                        <Send className="h-4 w-4" /> {t('admin.messages.review')}
                      </button>
                    </div>
                  </form>
                )}

                <div className="border-t border-white/10 p-5 sm:p-6" data-testid="preview-email">
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.messages.previewTitle')}</p>
                  <div className="rounded-xl bg-[#F3F2E9] p-5 text-[#1F201C]">
                    <p className="break-words font-serif text-lg font-semibold">{(pending ?? { subject }).subject.trim() || t('admin.messages.previewNoSubject')}</p>
                    <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">{(pending ?? { body }).body.trim() || t('admin.messages.previewNoBody')}</pre>
                  </div>
                </div>
              </section>

              <section aria-labelledby="history-title" className="min-w-0 rounded-2xl border border-white/10 bg-[#282924]">
                <div className="border-b border-white/10 px-5 py-5 sm:px-6">
                  <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.messages.historyEyebrow')}</p>
                  <h2 id="history-title" className="mt-1 font-serif text-xl">{t('admin.messages.historyTitle')}</h2>
                </div>
                {list.isLoading ? (
                  <div aria-label={t('admin.messages.loadingHistory')} className="space-y-3 p-4">{[1, 2, 3].map((k) => <div key={k} className="h-28 animate-pulse rounded-xl bg-white/5" />)}</div>
                ) : list.isError ? (
                  <div className="px-6 py-12 text-center">
                    <ShieldAlert className="mx-auto mb-4 h-8 w-8 text-[#E5836D]" />
                    <p role="alert" className="font-medium">{statusOf(list.error) === 403 ? t('admin.messages.historyForbidden') : t('admin.messages.historyFailed')}</p>
                    <button data-testid="button-retry-list" type="button" onClick={() => void list.refetch()} className="mt-5 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.messages.retry')}</button>
                  </div>
                ) : !data?.items.length ? (
                  <div className="px-6 py-14 text-center" data-testid="empty-history">
                    <MailWarning className="mx-auto mb-4 h-9 w-9 text-[#E5836D]" />
                    <h3 className="font-serif text-lg">{t('admin.messages.emptyTitle')}</h3>
                    <p className="mx-auto mt-2 max-w-xs text-sm text-[#A7A69C]">{t('admin.messages.emptyBody')}</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-white/10">
                    {data.items.map((m) => (
                      <li key={m.id} data-testid={`card-message-${m.id}`} className="p-5 sm:p-6">
                        <p className="break-words font-serif text-lg">{m.subject}</p>
                        <p className="mt-1 text-xs text-[#A7A69C]">{timeLabel(m.createdAt)} · {t('admin.messages.recipients', { count: n(m.recipients) })}</p>
                        <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                          {counters(m).map(([label, v, cls, hint]) => (
                            <div key={label} title={hint} className="rounded-lg bg-[#1F201C] p-3"><dt className="leading-snug text-[#A7A69C]">{label}</dt><dd className={`mt-1 font-serif text-xl ${cls}`}>{n(v)}</dd></div>
                          ))}
                        </dl>
                        <details className="mt-3 text-sm">
                          <summary data-testid={`toggle-message-${m.id}`} className="cursor-pointer text-[#E5836D] hover:underline">{t('admin.messages.viewBody')}</summary>
                          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#1F201C] p-4 font-sans text-[#C4C1B7]">{m.body}</pre>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="border-t border-white/10 px-5 py-3 text-xs text-[#85857D] sm:px-6">{t('admin.messages.autoRefresh')}</p>
              </section>
            </div>
          </>
        )}
      </main>

      {confirming && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[#11120F]/80 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !send.isPending) setConfirming(false); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="send-title" aria-describedby="send-desc" className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#282924] p-6 shadow-2xl sm:p-8">
            <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-[#BF5A46]/15 text-[#E5836D]"><Send className="h-5 w-5" /></span>
            <h2 id="send-title" className="font-serif text-2xl">{t('admin.messages.confirmTitle')}</h2>
            <div id="send-desc" className="mt-3 space-y-3 text-sm leading-relaxed text-[#C4C1B7]">
              <p>{t('admin.messages.confirmBodyBefore')}<strong data-testid="text-confirm-audience">{n(data?.audienceCount ?? 0)}</strong>{t('admin.messages.confirmBodyAfter')}</p>
              <div className="rounded-xl bg-[#1F201C] p-4">
                <p className="text-[11px] uppercase tracking-[.14em] text-[#A7A69C]">{t('admin.messages.subject')}</p>
                <p className="mt-1 break-words font-medium text-[#F3F2E9]">{trimmedSubject}</p>
                <p className="mt-3 text-[11px] uppercase tracking-[.14em] text-[#A7A69C]">{t('admin.messages.message')}</p>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-sans">{trimmedBody}</pre>
              </div>
            </div>
            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button data-testid="button-cancel-send" type="button" disabled={send.isPending} onClick={() => setConfirming(false)} className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:bg-white/10 disabled:opacity-50">{t('admin.messages.backToMessage')}</button>
              <button data-testid="button-confirm-send" type="button" autoFocus disabled={!canSend || invalid} onClick={() => submit({ requestId, subject: trimmedSubject, body: trimmedBody })} className="rounded-full bg-[#BF5A46] px-5 py-2.5 text-sm font-medium text-[#FFF8F2] hover:bg-[#A94C39] disabled:opacity-50">{send.isPending ? t('admin.messages.sending') : t('admin.messages.confirmSend')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
