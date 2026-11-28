import { useGetFeatureFlags } from "@workspace/api-client-react";

/**
 * Which optional integrations the server has keys for (GET /api/config/features). While loading, or if the call
 * fails, everything counts as available so buttons don't flicker; the server still refuses with a clear message.
 */
export function useFeatureFlags(): { payments: boolean; discord: boolean; email: boolean; isResolved: boolean } {
  const q = useGetFeatureFlags({ query: { staleTime: 5 * 60_000, retry: false } as never });
  const d = q.data;
  return {
    payments: d?.payments ?? true,
    discord: d?.discord ?? true,
    email: d?.email ?? true,
    isResolved: Boolean(d),
  };
}
