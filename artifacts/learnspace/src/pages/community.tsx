import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';
import { AlertTriangle, ExternalLink, Link2, RefreshCw, Ticket } from 'lucide-react';
import {
  getGetDiscordCommunityQueryKey, useConnectDiscord, useDisconnectDiscord,
  useGetDiscordCommunity, useSyncDiscordCommunity, type DiscordCommunity,
} from '@workspace/api-client-react';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { intlLocale, t } from '@/i18n';
import { site } from '@workspace/site-config';

const REQ = { headers: { 'X-Discord-Action': '1' } };

const callbackMessages: Record<string, { text: string; ok: boolean }> = {
  linked: { text: t('account.community.callbackLinked'), ok: true },
  cancelled: { text: t('account.community.callbackCancelled'), ok: false },
  failed: { text: t('account.community.callbackFailed'), ok: false },
  conflict: { text: t('account.community.callbackConflict', { site: site.name }), ok: false },
  expired: { text: t('account.community.callbackExpired'), ok: false },
};

const statusLabels: Record<string, string> = {
  unlinked: t('account.community.statusUnlinked'), pending: t('account.community.statusPending'), active: t('account.community.statusActive'),
  inactive: t('account.community.statusInactive'), not_member: t('account.community.statusNotMember'), error: t('account.community.statusError'),
  disconnecting: t('account.community.statusDisconnecting'),
};

function dateLabel(v: string | null) {
  if (!v) return t('account.community.never');
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? t('account.community.never') : new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(d);
}

export default function CommunityPage() {
  const qc = useQueryClient();
  const { isLoaded, userId } = useAuth();
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('discord');
    if (code) {
      setNotice(callbackMessages[code] ?? callbackMessages.failed);
      url.searchParams.delete('discord');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }, []);

  const key = [...getGetDiscordCommunityQueryKey(), userId];
  const q = useGetDiscordCommunity({
    query: { enabled: isLoaded && Boolean(userId), queryKey: key, staleTime: 0, refetchInterval: 30000, refetchOnMount: 'always' },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: getGetDiscordCommunityQueryKey() });
  const fail = (title: string) => () => toast({ title, description: t('account.community.tryLater'), variant: 'destructive' });
  const connect = useConnectDiscord({ request: REQ });
  const sync = useSyncDiscordCommunity({ request: REQ });
  const disconnect = useDisconnectDiscord({ request: REQ });

  const d: DiscordCommunity | undefined = q.data;
  const busy = connect.isPending || sync.isPending || disconnect.isPending;
  const live = d?.syncEnabled === true;

  function doConnect() {
    connect.mutate(undefined, {
      onSuccess: (r) => window.location.assign(r.url),
      onError: fail(t('account.community.connectFailed')),
    });
  }
  function doSync() {
    sync.mutate(undefined, {
      onSuccess: (next) => {
        qc.setQueryData(key, next); void refresh();
        toast(next.status === 'error'
          ? { title: t('account.community.syncNotDone'), description: next.lastError ?? t('account.community.syncRetryAuto'), variant: 'destructive' }
          : { title: t('account.community.synced') });
      },
      onError: fail(t('account.community.syncFailed')),
    });
  }
  function doDisconnect() {
    disconnect.mutate(undefined, {
      onSuccess: (next) => {
        qc.setQueryData(key, next); void refresh(); setConfirming(false);
        toast(next.disconnectPending || next.linked
          ? { title: t('account.community.disconnectPending'), description: t('account.community.disconnectPendingBody') }
          : { title: t('account.community.disconnected') });
      },
      onError: fail(t('account.community.disconnectFailed')),
    });
  }

  const active = d?.status === 'active' && d.hasLearningPass;
  const canReconnect = d?.status === 'not_member' || d?.status === 'error';

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <Navbar />
      <main className="flex-1 px-4 pb-20 pt-28 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">{t('account.community.eyebrow')}</p>
          <h1 className="mt-3 font-serif text-4xl sm:text-5xl">{t('account.community.title')}</h1>
          <p className="mt-3 text-muted-foreground">{t('account.community.subtitle')}</p>

          {notice && (
            <div role="status" data-testid="status-discord-callback" className={`mt-6 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${notice.ok ? 'border-accent/30 bg-accent/10' : 'border-primary/30 bg-primary/10'}`}>
              <span>{notice.text}</span>
              <button type="button" data-testid="button-dismiss-notice" onClick={() => setNotice(null)} className="text-xs underline">{t('account.community.close')}</button>
            </div>
          )}

          {q.isLoading || !isLoaded ? (
            <div aria-label={t('account.community.loading')} className="mt-8 h-64 animate-pulse rounded-2xl bg-muted" />
          ) : q.isError || !d ? (
            <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
              <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-primary" />
              <p role="alert" className="font-medium">{t('account.community.loadError')}</p>
              <Button data-testid="button-retry-community" className="mt-4 rounded-full" variant="outline" onClick={() => void q.refetch()}>{t('account.community.retry')}</Button>
            </div>
          ) : (
            <section className="mt-8 overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
              {!live && (
                <div data-testid="banner-discord-dev" className="border-b border-border bg-muted px-6 py-3 text-sm text-muted-foreground">
                  {t('account.community.devBanner')}
                </div>
              )}
              {!d.configured && (
                <div className="border-b border-border px-6 py-3 text-sm text-muted-foreground">{t('account.community.notConfigured')}</div>
              )}
              <div className="p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span data-testid="text-discord-status" className={`rounded-full px-3 py-1 text-xs font-semibold ${active ? 'bg-accent/15 text-accent' : 'bg-muted text-foreground/80'}`}>
                    {d.status === 'active' && !active ? t('account.community.statusRevokePending') : statusLabels[d.status] ?? t('account.community.statusUnknown')}
                  </span>
                  {d.linked && <span className="text-sm text-muted-foreground">{t('account.community.linkedAs')} <strong data-testid="text-discord-username" className="text-foreground">{d.discordUsername ?? t('account.community.discordAccount')}</strong></span>}
                </div>

                <h2 className="mt-5 font-serif text-2xl">
                  {active ? t('account.community.headingActive') : d.linked ? t('account.community.headingLinked') : t('account.community.headingConnect')}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {active
                    ? t('account.community.bodyActive', { site: site.name })
                    : d.status === 'disconnecting' || d.disconnectPending
                      ? t('account.community.bodyDisconnecting')
                      : d.status === 'not_member'
                        ? t('account.community.bodyNotMember')
                        : d.status === 'error'
                          ? t('account.community.bodyError')
                          : !d.hasLearningPass
                            ? t('account.community.bodyNoPass')
                            : t('account.community.bodyConnect')}
                </p>

                {!d.hasLearningPass && (
                  <div className="mt-5 flex items-start gap-3 rounded-xl border border-border bg-background p-4">
                    <Ticket className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                    <p className="text-sm text-muted-foreground">{t('account.community.noPassNotice')}{site.sections.learningPass && <> <Link href="/learning-pass" data-testid="link-learning-pass" className="font-medium text-primary underline">{t('account.community.seePass')}</Link></>}</p>
                  </div>
                )}
                {d.lastError && <p role="alert" className="mt-4 text-sm text-destructive">{t('account.community.lastError', { error: d.lastError })}</p>}
                {d.linked && <p className="mt-4 text-xs text-muted-foreground">{t('account.community.lastSynced', { date: dateLabel(d.lastSyncedAt) })}</p>}

                <div className="mt-6 flex flex-wrap gap-3">
                  {!d.linked && (
                    <Button data-testid="button-connect-discord" className="rounded-full" disabled={busy || !d.configured} onClick={doConnect}>
                      <Link2 className="mr-2 h-4 w-4" /> {connect.isPending ? t('account.community.redirecting') : t('account.community.connect')}
                    </Button>
                  )}
                  {d.linked && canReconnect && (
                    <Button data-testid="button-reconnect-discord" className="rounded-full" disabled={busy || !d.configured} onClick={doConnect}>
                      <Link2 className="mr-2 h-4 w-4" /> {t('account.community.reconnect')}
                    </Button>
                  )}
                  {d.linked && (
                    <Button data-testid="button-sync-discord" variant="outline" className="rounded-full" disabled={busy || !live} onClick={doSync}>
                      <RefreshCw className="mr-2 h-4 w-4" /> {sync.isPending ? t('account.community.syncing') : t('account.community.sync')}
                    </Button>
                  )}
                  {d.linked && (
                    <Button data-testid="button-disconnect-discord" variant="ghost" className="rounded-full text-destructive" disabled={busy || !live || d.disconnectPending} onClick={() => setConfirming(true)}>
                      {t('account.community.disconnect')}
                    </Button>
                  )}
                  {active && d.serverUrl && (
                    <Button asChild variant="outline" className="rounded-full">
                      <a data-testid="link-discord-server" href={d.serverUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-2 h-4 w-4" /> {t('account.community.openServer')}</a>
                    </Button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {confirming && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-foreground/50 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="dc-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
            <h2 id="dc-title" className="font-serif text-2xl">{t('account.community.confirmTitle')}</h2>
            <p className="mt-3 text-sm text-muted-foreground">{t('account.community.confirmBody')}</p>
            <div className="mt-6 flex justify-end gap-3">
              <Button data-testid="button-cancel-disconnect" variant="outline" className="rounded-full" disabled={disconnect.isPending} onClick={() => setConfirming(false)}>{t('account.community.cancel')}</Button>
              <Button data-testid="button-confirm-disconnect" className="rounded-full" disabled={disconnect.isPending} onClick={doDisconnect}>{disconnect.isPending ? t('account.community.disconnecting') : t('account.community.confirmDisconnect')}</Button>
            </div>
          </div>
        </div>
      )}
      <Footer />
    </div>
  );
}
