import { useAuth } from '@clerk/react';
import { Redirect, useLocation } from 'wouter';
import { ContentLoading } from '@/components/content-state';
import { t } from '@/i18n';

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isLoaded, userId } = useAuth();
  const [location] = useLocation();

  if (!isLoaded) return <ContentLoading label={t('common.verifyingAccount')} />;

  if (!userId) {
    const returnTo = encodeURIComponent(location);
    return <Redirect to={`/sign-in?returnTo=${returnTo}`} />;
  }

  return <>{children}</>;
}
