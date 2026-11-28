import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import {
  ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, LockKeyhole,
  RefreshCw, Search, Shield, ShieldAlert, Ticket, UserRound, Users, X,
} from 'lucide-react';
import {
  getGetAdminUserQueryKey, getGetCreatorAccessQueryKey, getListAdminUsersQueryKey, useGetAdminUser,
  useGetCreatorAccess, useListAdminUsers, useUpdateAdminUser,
  type AdminUser, type AdminUserRole,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';
import { t, formatNumber, intlLocale } from '@/i18n';

const roleLabels: Record<AdminUserRole, string> = {
  learner: t('admin.users.roleLearner'),
  creator: t('admin.users.roleCreator'),
  admin: t('admin.users.roleAdmin'),
};

function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status: unknown }).status) : undefined;
}

function dateLabel(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'long' }).format(date);
}

function displayName(user: AdminUser): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || t('admin.users.unnamed');
}

type PendingChange = { userId: string; name: string; role?: AdminUserRole; disabled?: boolean };

export default function AdminUsersPage() {
  const queryClient = useQueryClient();
  const { isLoaded, userId } = useAuth();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const access = useGetCreatorAccess({
    query: {
      enabled: isLoaded && Boolean(userId),
      queryKey: [...getGetCreatorAccessQueryKey(), userId],
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });
  const allowed = access.data?.isAdmin === true;
  const params = { ...(search ? { q: search } : {}), page };
  const list = useListAdminUsers(params, {
    query: { enabled: allowed && Boolean(userId), queryKey: [...getListAdminUsersQueryKey(params), userId], retry: false },
  });
  const detail = useGetAdminUser(selectedId ?? '', {
    query: { enabled: allowed && Boolean(selectedId) && Boolean(userId), queryKey: [...getGetAdminUserQueryKey(selectedId ?? ''), userId], retry: false },
  });
  const update = useUpdateAdminUser();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = input.trim().slice(0, 100);
      if (next !== search) {
        setSearch(next);
        setPage(1);
        setSelectedId(null);
        setFeedback(null);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [input, search]);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !update.isPending) setPending(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending, update.isPending]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(input.trim().slice(0, 100));
    setPage(1);
    setSelectedId(null);
    setFeedback(null);
  }

  function confirmChange() {
    if (!pending || !detail.data?.canManage || detail.data.id !== pending.userId) return;
    const change = pending;
    update.mutate(
      { userId: change.userId, data: change.role ? { role: change.role } : { disabled: change.disabled } },
      {
        onSuccess: (updated) => {
          queryClient.setQueryData([...getGetAdminUserQueryKey(change.userId), userId], updated);
          void queryClient.invalidateQueries({ queryKey: getListAdminUsersQueryKey() });
          setFeedback({
            kind: 'success',
            text: change.role
              ? t('admin.users.roleChanged', { name: displayName(updated), role: roleLabels[updated.role] })
              : updated.disabledAt
                ? t('admin.users.accessStopped', { name: displayName(updated) })
                : t('admin.users.accessRestored', { name: displayName(updated) }),
          });
          setPending(null);
        },
        onError: (error) => {
          setPending(null);
          setFeedback({
            kind: 'error',
            text: statusOf(error) === 403
              ? t('admin.users.changeForbidden')
              : t('admin.users.changeFailed'),
          });
        },
      },
    );
  }

  const user = detail.data;
  const totalPages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const pageStart = list.data && list.data.total > 0 ? (list.data.page - 1) * list.data.pageSize + 1 : 0;
  const pageEnd = list.data ? Math.min(list.data.page * list.data.pageSize, list.data.total) : 0;

  return (
    <div className="min-h-[100dvh] bg-[#1F201C] text-[#F3F2E9]">
      <header className="border-b border-white/10 bg-[#1F201C]">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/creator" data-testid="link-creator-home" className="font-serif text-xl font-semibold tracking-tight transition-colors hover:text-[#E5836D]">
            {site.name} <span className="text-[#E5836D]">{t('admin.users.brandSuffix')}</span>
          </Link>
          <div className="flex items-center gap-5">
            {allowed && <Link href="/admin/course-announcements" data-testid="link-course-announcements" className="text-xs text-[#B5B3A9] hover:text-[#F3F2E9] sm:text-sm">{t('admin.users.navAnnouncements')}</Link>}
            {allowed && <Link href="/admin/discord" data-testid="link-admin-discord" className="text-xs text-[#B5B3A9] hover:text-[#F3F2E9] sm:text-sm">{t('admin.users.navDiscord')}</Link>}
            {allowed && <Link href="/admin/member-messages" data-testid="link-member-messages" className="text-xs text-[#B5B3A9] hover:text-[#F3F2E9] sm:text-sm">{t('admin.users.navMessages')}</Link>}
            <Link href="/creator" data-testid="link-creator-workspace" className="inline-flex items-center gap-2 text-xs text-[#B5B3A9] hover:text-[#F3F2E9] sm:text-sm">
              <ArrowLeft className="h-4 w-4" /> {t('admin.users.navWorkspace')}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-9 sm:px-6 sm:pt-12">
        <div className="mb-9 flex flex-wrap items-end justify-between gap-5 border-b border-white/10 pb-9">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E5836D]">{t('admin.users.eyebrow')}</p>
            <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">{t('admin.users.title')}</h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#A7A69C] sm:text-base">
              {t('admin.users.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-full border border-white/10 bg-[#282924] px-4 py-2 text-xs text-[#C4C1B7]">
            <span className="h-2 w-2 rounded-full bg-[#A8D9AD]" /> {t('admin.users.panelBadge')}
          </div>
        </div>

        {!isLoaded || access.isLoading ? (
          <div aria-label={t('admin.users.checkingAccess')} className="space-y-5">
            <div className="h-14 animate-pulse rounded-2xl bg-[#282924]" />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]"><div className="h-96 animate-pulse rounded-2xl bg-[#282924]" /><div className="h-96 animate-pulse rounded-2xl bg-[#282924]" /></div>
          </div>
        ) : access.isError || !allowed ? (
          <section className="max-w-xl rounded-2xl border border-[#BF5A46]/30 bg-[#282924] p-8" aria-labelledby="restricted-title">
            <ShieldAlert className="mb-5 h-8 w-8 text-[#E5836D]" />
            <h2 id="restricted-title" className="font-serif text-2xl">{access.isError && statusOf(access.error) !== 403 ? t('admin.users.accessCheckFailedTitle') : t('admin.users.restrictedTitle')}</h2>
            <p role="alert" className="mt-3 text-sm leading-relaxed text-[#C4C1B7]">
              {access.isError && statusOf(access.error) !== 403
                ? t('admin.users.accessCheckFailedBody')
                : t('admin.users.restrictedBody', { site: site.name })}
            </p>
            {access.isError && statusOf(access.error) !== 403 && <button data-testid="button-retry-access" type="button" onClick={() => void access.refetch()} className="mt-6 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.users.retry')}</button>}
            <Link href="/creator" data-testid="link-return-creator" className="mt-6 inline-flex items-center gap-2 text-sm text-[#E5836D] hover:underline">{t('admin.users.backToWorkspace')} <ArrowRight className="h-4 w-4" /></Link>
          </section>
        ) : (
          <>
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <form onSubmit={submitSearch} role="search" className="w-full max-w-xl">
                <label htmlFor="admin-user-search" className="mb-2 block text-xs font-medium uppercase tracking-[0.15em] text-[#A7A69C]">{t('admin.users.searchLabel')}</label>
                <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#282924] px-4 focus-within:border-[#E5836D]">
                  <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#A7A69C]" />
                  <input id="admin-user-search" data-testid="input-search-users" value={input} onChange={(event) => setInput(event.target.value)} maxLength={100} placeholder={t('admin.users.searchPlaceholder')} className="min-w-0 flex-1 bg-transparent py-3 text-sm text-[#F3F2E9] outline-none placeholder:text-[#85857D]" />
                  {input && <button data-testid="button-clear-search" type="button" onClick={() => { setInput(''); setSearch(''); setPage(1); setSelectedId(null); }} aria-label={t('admin.users.clearSearch')} className="rounded p-1 text-[#A7A69C] hover:text-white"><X className="h-4 w-4" /></button>}
                  <button data-testid="button-submit-search" type="submit" className="border-l border-white/15 py-1 pl-3 text-xs font-semibold text-[#E5836D] hover:text-[#F3F2E9]">{t('admin.users.searchSubmit')}</button>
                </div>
              </form>
              <button data-testid="button-refresh-users" type="button" disabled={list.isFetching} onClick={() => void list.refetch()} className="inline-flex shrink-0 items-center gap-2 self-start rounded-full border border-white/15 px-4 py-2 text-sm text-[#C4C1B7] hover:bg-white/5 hover:text-white disabled:opacity-50 sm:self-auto">
                <RefreshCw className="h-4 w-4" /> {t('admin.users.reload')}
              </button>
            </div>

            {feedback && <div role={feedback.kind === 'error' ? 'alert' : 'status'} data-testid="status-admin-change" className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${feedback.kind === 'success' ? 'border-[#46684F]/50 bg-[#46684F]/20 text-[#B8DABD]' : 'border-[#BF5A46]/40 bg-[#BF5A46]/10 text-[#F5B19F]'}`}>
              {feedback.kind === 'success' ? <Check className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
              <span>{feedback.text}</span>
              <button type="button" data-testid="button-dismiss-feedback" aria-label={t('admin.users.dismiss')} onClick={() => setFeedback(null)} className="ml-auto"><X className="h-4 w-4" /></button>
            </div>}

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.13fr)_minmax(340px,.87fr)]">
              <section aria-labelledby="users-heading" className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#282924]">
                <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
                  <div><p className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.users.directoryEyebrow')}</p><h2 id="users-heading" className="mt-1 font-serif text-xl">{t('admin.users.directoryTitle')}</h2></div>
                  {list.data && <span data-testid="text-users-total" className="text-xs text-[#A7A69C]">{t('admin.users.accountsCount', { count: formatNumber(list.data.total) })}</span>}
                </div>
                {list.isLoading ? (
                  <div aria-label={t('admin.users.loadingUsers')} className="space-y-1 p-3">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="h-[76px] animate-pulse rounded-lg bg-white/5" />)}</div>
                ) : list.isError ? (
                  <div className="px-6 py-14 text-center">
                    <ShieldAlert className="mx-auto mb-4 h-8 w-8 text-[#E5836D]" />
                    <p role="alert" className="font-medium">{statusOf(list.error) === 403 ? t('admin.users.listForbidden') : t('admin.users.listFailed')}</p>
                    <p className="mt-2 text-sm text-[#A7A69C]">{t('admin.users.listFailedHelp')}</p>
                    <button data-testid="button-retry-users" type="button" onClick={() => void list.refetch()} className="mt-5 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.users.retry')}</button>
                  </div>
                ) : !list.data?.items.length ? (
                  <div className="px-6 py-16 text-center">
                    <Users className="mx-auto mb-5 h-10 w-10 text-[#E5836D]" />
                    <h3 className="font-serif text-xl">{search ? t('admin.users.noMatchTitle') : t('admin.users.emptyTitle')}</h3>
                    <p className="mx-auto mt-2 max-w-xs text-sm text-[#A7A69C]">{search ? t('admin.users.noMatchBody') : t('admin.users.emptyBody')}</p>
                    {search && <button data-testid="button-reset-search" type="button" onClick={() => { setInput(''); setSearch(''); setPage(1); }} className="mt-5 text-sm text-[#E5836D] hover:underline">{t('admin.users.clearSearch')}</button>}
                  </div>
                ) : (
                  <ul>
                    {list.data.items.map((entry) => (
                      <li key={entry.id} className="border-b border-white/10 last:border-0">
                        <button type="button" data-testid={`button-select-user-${entry.id}`} onClick={() => { setSelectedId(entry.id); setFeedback(null); }} aria-current={selectedId === entry.id ? 'true' : undefined} className={`group flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E5836D] sm:px-6 ${selectedId === entry.id ? 'bg-[#BF5A46]/10' : ''}`}>
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#3C3D35] font-serif text-lg text-[#EAC398]">{(entry.firstName || entry.email || '?').charAt(0).toUpperCase()}</span>
                          <span className="min-w-0 flex-1">
                            <span data-testid={`text-user-name-${entry.id}`} className="block truncate text-sm font-medium">{displayName(entry)}</span>
                            <span className="mt-1 block truncate text-xs text-[#A7A69C]">{entry.email || t('admin.users.noEmail')}</span>
                          </span>
                          <span className="hidden shrink-0 text-right sm:block">
                            <span className="block text-xs text-[#C4C1B7]">{roleLabels[entry.role]}</span>
                            <span className={`mt-1 block text-[11px] ${entry.disabledAt ? 'text-[#F5B19F]' : 'text-[#A8D9AD]'}`}>{entry.disabledAt ? t('admin.users.accessStoppedBadge') : t('admin.users.activeBadge')}</span>
                          </span>
                          <ChevronRight aria-hidden="true" className={`h-4 w-4 shrink-0 ${selectedId === entry.id ? 'text-[#E5836D]' : 'text-[#77786F] group-hover:text-white'}`} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {list.data && list.data.total > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-4 text-xs text-[#A7A69C] sm:px-6">
                    <span data-testid="text-pagination-range">{t('admin.users.paginationRange', { start: pageStart, end: pageEnd, total: formatNumber(list.data.total) })}</span>
                    <div className="flex items-center gap-3">
                      <button type="button" data-testid="button-previous-page" disabled={page <= 1 || list.isFetching} onClick={() => { setPage(page - 1); setSelectedId(null); }} aria-label={t('admin.users.previousPage')} className="rounded-lg border border-white/15 p-2 text-[#F3F2E9] hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"><ChevronLeft className="h-4 w-4" /></button>
                      <span data-testid="text-current-page">{t('admin.users.pageOf', { page: list.data.page, total: totalPages })}</span>
                      <button type="button" data-testid="button-next-page" disabled={page >= totalPages || list.isFetching} onClick={() => { setPage(page + 1); setSelectedId(null); }} aria-label={t('admin.users.nextPage')} className="rounded-lg border border-white/15 p-2 text-[#F3F2E9] hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"><ChevronRight className="h-4 w-4" /></button>
                    </div>
                  </div>
                )}
              </section>

              <aside aria-label={t('admin.users.detailAria')} className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#282924] lg:sticky lg:top-6">
                {!selectedId ? (
                  <div className="flex min-h-[430px] flex-col items-center justify-center px-8 text-center">
                    <span className="mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-[#34352F]"><UserRound className="h-7 w-7 text-[#E5836D]" /></span>
                    <h2 className="font-serif text-2xl">{t('admin.users.selectTitle')}</h2>
                    <p className="mt-3 max-w-xs text-sm leading-relaxed text-[#A7A69C]">{t('admin.users.selectBody')}</p>
                  </div>
                ) : detail.isLoading ? (
                  <div aria-label={t('admin.users.loadingDetail')} className="space-y-5 p-7"><div className="h-12 w-12 animate-pulse rounded-full bg-white/10" /><div className="h-7 w-2/3 animate-pulse rounded bg-white/10" /><div className="h-32 animate-pulse rounded-xl bg-white/5" /><div className="h-36 animate-pulse rounded-xl bg-white/5" /></div>
                ) : detail.isError || !user ? (
                  <div className="p-7"><ShieldAlert className="mb-4 h-8 w-8 text-[#E5836D]" /><h2 className="font-serif text-xl">{t('admin.users.detailUnavailable')}</h2><p role="alert" className="mt-2 text-sm text-[#A7A69C]">{statusOf(detail.error) === 403 ? t('admin.users.detailForbidden') : t('admin.users.detailFailed')}</p><button data-testid="button-retry-detail" type="button" onClick={() => void detail.refetch()} className="mt-5 rounded-full border border-white/20 px-5 py-2 text-sm hover:bg-white/10">{t('admin.users.retry')}</button></div>
                ) : (
                  <>
                    <div className="border-b border-white/10 p-6 sm:p-7">
                      <div className="mb-5 flex items-start justify-between gap-3">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#3C3D35] font-serif text-xl text-[#EAC398]">{(user.firstName || user.email || '?').charAt(0).toUpperCase()}</span>
                        <span data-testid="status-user-access" className={`rounded-full px-3 py-1 text-xs font-medium ${user.disabledAt ? 'bg-[#BF5A46]/15 text-[#F5B19F]' : 'bg-[#46684F]/25 text-[#B8DABD]'}`}>{user.disabledAt ? t('admin.users.accessStoppedBadge') : t('admin.users.accessActiveBadge')}</span>
                      </div>
                      <h2 data-testid="text-selected-user-name" className="break-words font-serif text-2xl">{displayName(user)}</h2>
                      <p data-testid="text-selected-user-email" className="mt-1 break-all text-sm text-[#A7A69C]">{user.email || t('admin.users.noEmail')}</p>
                      <p className="mt-4 break-all font-mono text-[11px] text-[#85857D]">ID {user.id}</p>
                    </div>
                    <div className="space-y-7 p-6 sm:p-7">
                      <section aria-label={t('admin.users.infoTitle')}>
                        <p className="mb-4 text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.users.infoTitle')}</p>
                        <dl className="divide-y divide-white/10 text-sm">
                          <div className="flex justify-between gap-4 py-3"><dt className="text-[#A7A69C]">{t('admin.users.infoCreated')}</dt><dd data-testid="text-user-created" className="text-right">{dateLabel(user.createdAt)}</dd></div>
                          <div className="flex justify-between gap-4 py-3"><dt className="text-[#A7A69C]">{t('admin.users.infoRole')}</dt><dd data-testid="text-user-role" className="text-right">{roleLabels[user.role]}</dd></div>
                          <div className="flex justify-between gap-4 py-3"><dt className="text-[#A7A69C]">{t('admin.users.infoRoleSource')}</dt><dd className="text-right">{user.roleSource === 'assigned' ? t('admin.users.roleSourceAssigned') : user.roleSource === 'bootstrap' ? t('admin.users.roleSourceBootstrap') : t('admin.users.roleSourceDefault')}</dd></div>
                          {user.disabledAt && <div className="flex justify-between gap-4 py-3"><dt className="text-[#A7A69C]">{t('admin.users.infoDisabledSince')}</dt><dd className="text-right">{dateLabel(user.disabledAt)}</dd></div>}
                        </dl>
                      </section>
                      <section aria-label={t('admin.users.passAria')} className="flex gap-3 rounded-xl border border-white/10 bg-[#1F201C] p-4">
                        <Ticket className="mt-0.5 h-5 w-5 shrink-0 text-[#EAC398]" />
                        <div><p data-testid="status-learning-pass" className="text-sm font-medium">{user.hasLearningPass ? t('admin.users.passActive') : t('admin.users.passNone')}</p><p className="mt-1 text-xs leading-relaxed text-[#A7A69C]">{user.hasLearningPass ? t('admin.users.passProvider', { provider: user.learningPassProvider || t('admin.users.notAvailable') }) : t('admin.users.passNoneBody')}</p></div>
                      </section>
                      <section aria-label={t('admin.users.manageTitle')} className="border-t border-white/10 pt-6">
                        <p className="mb-4 text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]">{t('admin.users.manageTitle')}</p>
                        <label htmlFor="user-role" className="mb-2 block text-sm font-medium">{t('admin.users.roleLabel')}</label>
                        <select id="user-role" data-testid="select-user-role" value={user.role} disabled={!user.canManage || update.isPending} onChange={(event) => { const role = event.target.value as AdminUserRole; if (role !== user.role) setPending({ userId: user.id, name: displayName(user), role }); }} className="w-full rounded-xl border border-white/15 bg-[#1F201C] px-4 py-3 text-sm text-[#F3F2E9] outline-none focus-visible:ring-2 focus-visible:ring-[#E5836D] disabled:cursor-not-allowed disabled:opacity-45">
                          <option value="learner">{roleLabels.learner}</option><option value="creator">{roleLabels.creator}</option><option value="admin">{roleLabels.admin}</option>
                        </select>
                        <p className="mt-2 text-xs leading-relaxed text-[#A7A69C]">{t('admin.users.roleHelp')}</p>
                        <div className="mt-6 border-t border-white/10 pt-5">
                          <div className="flex items-start gap-3"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[#E5836D]" /><p className="text-xs leading-relaxed text-[#A7A69C]">{t('admin.users.stopAccessHelp')}</p></div>
                          <button type="button" data-testid="button-toggle-user-access" disabled={!user.canManage || update.isPending} onClick={() => setPending({ userId: user.id, name: displayName(user), disabled: !user.disabledAt })} className={`mt-4 w-full rounded-xl border px-4 py-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${user.disabledAt ? 'border-[#46684F]/50 bg-[#46684F]/20 text-[#B8DABD] hover:bg-[#46684F]/35' : 'border-[#BF5A46]/40 bg-[#BF5A46]/10 text-[#F5B19F] hover:bg-[#BF5A46]/20'}`}>{user.disabledAt ? t('admin.users.restoreAccessButton') : t('admin.users.stopAccessButton')}</button>
                        </div>
                        {!user.canManage && <p data-testid="status-cannot-manage" className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-[#EAC398]"><Shield className="h-4 w-4 shrink-0" /> {t('admin.users.cannotManage')}</p>}
                      </section>
                    </div>
                  </>
                )}
              </aside>
            </div>
          </>
        )}
      </main>

      {pending && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#11120F]/80 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !update.isPending) setPending(null); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-description" className="w-full max-w-md rounded-2xl border border-white/15 bg-[#282924] p-6 shadow-2xl sm:p-8">
            <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-[#BF5A46]/15 text-[#E5836D]"><ShieldAlert className="h-5 w-5" /></span>
            <h2 id="confirm-title" className="font-serif text-2xl">{pending.role ? t('admin.users.confirmRoleTitle') : pending.disabled ? t('admin.users.confirmStopTitle') : t('admin.users.confirmRestoreTitle')}</h2>
            <p id="confirm-description" className="mt-3 text-sm leading-relaxed text-[#C4C1B7]">{pending.role
              ? pending.role === 'admin'
                ? t('admin.users.confirmAdminBody', { name: pending.name })
                : pending.role === 'creator'
                  ? t('admin.users.confirmCreatorBody', { name: pending.name })
                  : t('admin.users.confirmLearnerBody', { name: pending.name })
              : pending.disabled
                ? t('admin.users.confirmStopBody', { name: pending.name })
                : t('admin.users.confirmRestoreBody', { name: pending.name })}</p>
            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button data-testid="button-cancel-change" type="button" disabled={update.isPending} onClick={() => setPending(null)} className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:bg-white/10 disabled:opacity-50">{t('admin.users.cancel')}</button>
              <button data-testid="button-confirm-change" type="button" autoFocus disabled={update.isPending} onClick={confirmChange} className="rounded-full bg-[#BF5A46] px-5 py-2.5 text-sm font-medium text-[#FFF8F2] hover:bg-[#A94C39] disabled:opacity-50">{update.isPending ? t('admin.users.saving') : pending.role ? t('admin.users.saveRole') : pending.disabled ? t('admin.users.stopAccess') : t('admin.users.restoreAccess')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}