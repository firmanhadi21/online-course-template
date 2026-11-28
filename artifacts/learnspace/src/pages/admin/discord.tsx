import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, ExternalLink, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import {
  getGetCreatorAccessQueryKey, getListDiscordMembersQueryKey, useGetCreatorAccess,
  useListDiscordMembers, useSyncDiscordMember,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';
import { toast } from '@/hooks/use-toast';
import { t, formatNumber, intlLocale } from '@/i18n';

const REQ = { headers: { 'X-Discord-Action': '1' } };
const lbl = 'text-[11px] font-semibold uppercase tracking-[.18em] text-[#E5836D]';

function dateLabel(v: string | null) {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

export default function AdminDiscordPage() {
  const qc = useQueryClient();
  const { isLoaded, userId } = useAuth();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const access = useGetCreatorAccess({
    query: { enabled: isLoaded && Boolean(userId), queryKey: [...getGetCreatorAccessQueryKey(), userId], staleTime: 0, refetchOnMount: 'always' },
  });
  const allowed = access.data?.isAdmin === true;
  const params = { page, ...(search ? { search } : {}) };
  const list = useListDiscordMembers(params, {
    query: {
      enabled: allowed && Boolean(userId), queryKey: [...getListDiscordMembersQueryKey(params), userId],
      staleTime: 0, refetchInterval: 30000, retry: false,
    },
  });
  const sync = useSyncDiscordMember({ request: REQ });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const n = input.trim().slice(0, 100);
      if (n !== search) { setSearch(n); setPage(1); }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [input, search]);

  const d = list.data;
  const live = d?.syncEnabled === true;
  const totalPages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;

  function copy(text: string) {
    navigator.clipboard.writeText(text).then(
      () => toast({ title: t('admin.discord.copied') }),
      () => toast({ title: t('admin.discord.copyFailed'), variant: 'destructive' }),
    );
  }
  function syncMember(id: string) {
    setSyncingId(id);
    sync.mutate({ data: { userId: id } }, {
      onSuccess: () => { void qc.invalidateQueries({ queryKey: getListDiscordMembersQueryKey() }); toast({ title: t('admin.discord.synced') }); },
      onError: () => toast({ title: t('admin.discord.syncFailedTitle'), description: t('admin.discord.syncFailedBody'), variant: 'destructive' }),
      onSettled: () => setSyncingId(null),
    });
  }

  return (
    <div className="min-h-[100dvh] bg-[#1F201C] text-[#F3F2E9]">
      <header className="border-b border-white/10">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/creator" className="font-serif text-xl font-semibold">{site.name} <span className="text-[#E5836D]">{t('admin.discord.brandSuffix')}</span></Link>
          <Link href="/creator" data-testid="link-creator-workspace" className="inline-flex items-center gap-2 text-sm text-[#B5B3A9] hover:text-[#F3F2E9]"><ArrowLeft className="h-4 w-4" /> {t('admin.discord.navWorkspace')}</Link>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-10 sm:px-6">
        <p className={lbl}>{t('admin.discord.eyebrow')}</p>
        <h1 className="mt-3 font-serif text-4xl sm:text-5xl">{t('admin.discord.title')}</h1>
        <p className="mt-3 max-w-xl text-sm text-[#A7A69C]">{t('admin.discord.subtitle')}</p>
        <div className="mt-4 flex gap-5 text-sm">
          <Link href="/admin/users" data-testid="link-admin-users" className="text-[#E5836D] hover:underline">{t('admin.discord.navUsers')}</Link>
          {site.sections.learningPass && <Link href="/creator/learning-pass" data-testid="link-manual-grants" className="text-[#E5836D] hover:underline">{t('admin.discord.navManualPass')}</Link>}
        </div>

        {!isLoaded || access.isLoading ? (
          <div className="mt-8 h-64 animate-pulse rounded-2xl bg-[#282924]" />
        ) : access.isError || !allowed ? (
          <section className="mt-8 max-w-xl rounded-2xl border border-[#BF5A46]/30 bg-[#282924] p-8">
            <ShieldAlert className="mb-4 h-8 w-8 text-[#E5836D]" />
            <h2 className="font-serif text-2xl">{t('admin.discord.restrictedTitle')}</h2>
            <p role="alert" className="mt-3 text-sm text-[#C4C1B7]">{access.isError ? t('admin.discord.accessCheckFailed') : t('admin.discord.restrictedBody', { site: site.name })}</p>
            {access.isError && <button data-testid="button-retry-access" type="button" onClick={() => void access.refetch()} className="mt-5 rounded-full border border-white/20 px-5 py-2 text-sm">{t('admin.discord.retry')}</button>}
          </section>
        ) : (
          <>
            {d && !live && <div data-testid="banner-admin-dev" className="mt-8 rounded-xl border border-[#EAC398]/30 bg-[#EAC398]/10 px-4 py-3 text-sm text-[#EAC398]">{t('admin.discord.devMode')}</div>}

            <section className="mt-8 rounded-2xl border border-white/10 bg-[#282924] p-6">
              <p className={lbl}>{t('admin.discord.setupEyebrow')}</p>
              {!d ? <div className="mt-4 h-24 animate-pulse rounded bg-white/5" /> : (
                <div className="mt-3 space-y-5 text-sm">
                  <p data-testid="text-setup-status" className={d.setupReady ? 'text-[#B8DABD]' : 'text-[#F5B19F]'}>{d.setupReady ? t('admin.discord.setupReady') : t('admin.discord.setupIncomplete')} {d.setupMessage}</p>
                  <ol className="list-decimal space-y-4 pl-5 text-[#C4C1B7]">
                    <li>
                      {t('admin.discord.step1')}
                      <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-[#1F201C] px-3 py-2">
                        <code data-testid="text-redirect-uri" className="min-w-0 flex-1 break-all font-mono text-xs">{d.redirectUri}</code>
                        <button type="button" data-testid="button-copy-redirect" aria-label={t('admin.discord.copyRedirect')} onClick={() => copy(d.redirectUri)} className="rounded p-1.5 hover:bg-white/10"><Copy className="h-4 w-4" /></button>
                      </div>
                    </li>
                    <li>
                      {t('admin.discord.step2')}
                      <div className="mt-2"><a data-testid="link-install-bot" href={d.installUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-[#BF5A46] px-4 py-2 text-xs font-medium text-[#FFF8F2] hover:bg-[#A94C39]">{t('admin.discord.installBot')} <ExternalLink className="h-3.5 w-3.5" /></a></div>
                    </li>
                    <li>{t('admin.discord.step3')}</li>
                  </ol>
                  {d.serverUrl && <a href={d.serverUrl} target="_blank" rel="noopener noreferrer" className="text-[#E5836D] hover:underline">{t('admin.discord.openServer')}</a>}
                </div>
              )}
            </section>

            <section className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-[#282924]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-5">
                <div><p className={lbl}>{t('admin.discord.membersEyebrow')}</p><h2 className="mt-1 font-serif text-xl">{t('admin.discord.membersTitle')} {d && <span className="text-sm text-[#A7A69C]">({formatNumber(d.total)})</span>}</h2></div>
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <div className="flex flex-1 items-center gap-2 rounded-xl border border-white/15 bg-[#1F201C] px-3 focus-within:border-[#E5836D]">
                    <Search aria-hidden className="h-4 w-4 text-[#A7A69C]" />
                    <input data-testid="input-search-discord" aria-label={t('admin.discord.searchAria')} value={input} onChange={(e) => setInput(e.target.value)} maxLength={100} placeholder={t('admin.discord.searchPlaceholder')} className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-[#85857D] sm:w-64" />
                  </div>
                  <button type="button" data-testid="button-refresh-discord" aria-label={t('admin.discord.reload')} disabled={list.isFetching} onClick={() => void list.refetch()} className="rounded-xl border border-white/15 p-2.5 hover:bg-white/5 disabled:opacity-50"><RefreshCw className="h-4 w-4" /></button>
                </div>
              </div>
              {list.isLoading ? (
                <div className="space-y-1 p-3">{[1, 2, 3, 4].map((n) => <div key={n} className="h-16 animate-pulse rounded-lg bg-white/5" />)}</div>
              ) : list.isError ? (
                <div className="px-6 py-14 text-center"><p role="alert" className="font-medium">{t('admin.discord.listFailed')}</p><button data-testid="button-retry-discord" type="button" onClick={() => void list.refetch()} className="mt-4 rounded-full border border-white/20 px-5 py-2 text-sm">{t('admin.discord.retry')}</button></div>
              ) : !d?.members.length ? (
                <div className="px-6 py-14 text-center"><h3 className="font-serif text-xl">{search ? t('admin.discord.noMatchTitle') : t('admin.discord.emptyTitle')}</h3><p className="mt-2 text-sm text-[#A7A69C]">{search ? t('admin.discord.noMatchBody') : t('admin.discord.emptyBody')}</p></div>
              ) : (
                <ul>
                  {d.members.map((m) => (
                    <li key={m.userId} data-testid={`row-discord-${m.userId}`} className="flex flex-wrap items-center gap-3 border-b border-white/10 px-5 py-4 last:border-0">
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="truncate text-sm font-medium">{m.name || m.email || t('admin.discord.unnamed')}</p>
                        <p className="truncate text-xs text-[#A7A69C]">{m.email ?? t('admin.discord.noEmail')}</p>
                        <p className="mt-1 truncate font-mono text-[11px] text-[#85857D]">{m.discordUsername} · {m.discordUserId}</p>
                      </div>
                      <div className="text-xs text-[#C4C1B7]">
                        <p>{t('admin.discord.statusLabel')} <span data-testid={`text-status-${m.userId}`}>{m.status}</span></p>
                        <p className={m.hasLearningPass ? 'text-[#A8D9AD]' : 'text-[#F5B19F]'}>{m.hasLearningPass ? t('admin.discord.passActive') : t('admin.discord.passNone')}{m.disabled ? t('admin.discord.accessStoppedSuffix') : ''}</p>
                        <p className="text-[#85857D]">{t('admin.discord.lastSynced', { date: dateLabel(m.lastSyncedAt) })}</p>
                        {m.lastError && <p className="text-[#F5B19F]">{t('admin.discord.lastError', { error: m.lastError })}</p>}
                      </div>
                      <button type="button" data-testid={`button-sync-${m.userId}`} disabled={!live || sync.isPending} onClick={() => syncMember(m.userId)} className="rounded-full border border-white/20 px-4 py-1.5 text-xs hover:bg-white/10 disabled:opacity-40">{syncingId === m.userId ? t('admin.discord.syncing') : t('admin.discord.sync')}</button>
                    </li>
                  ))}
                </ul>
              )}
              {d && d.total > 0 && (
                <div className="flex items-center justify-between border-t border-white/10 px-5 py-4 text-xs text-[#A7A69C]">
                  <span data-testid="text-discord-page">{t('admin.discord.pageOf', { page: d.page, total: totalPages })}</span>
                  <div className="flex gap-2">
                    <button type="button" data-testid="button-prev-discord" aria-label={t('admin.discord.previousPage')} disabled={page <= 1 || list.isFetching} onClick={() => setPage(page - 1)} className="rounded-lg border border-white/15 p-2 disabled:opacity-35"><ChevronLeft className="h-4 w-4" /></button>
                    <button type="button" data-testid="button-next-discord" aria-label={t('admin.discord.nextPage')} disabled={page >= totalPages || list.isFetching} onClick={() => setPage(page + 1)} className="rounded-lg border border-white/15 p-2 disabled:opacity-35"><ChevronRight className="h-4 w-4" /></button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
