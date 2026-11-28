import { useAuth } from "@clerk/react";
import {
  getGetLearningPassStatusQueryKey,
  useGetLearningPassStatus,
} from "@workspace/api-client-react";

export function useLearningPassAccess() {
  const { isLoaded, userId } = useAuth();
  const query = useGetLearningPassStatus({
    query: {
      queryKey: getGetLearningPassStatusQueryKey(),
      enabled: isLoaded && Boolean(userId),
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
    },
    request: {
      credentials: "include",
    },
  });

  return {
    hasAccess: query.data?.hasAccess === true,
    isCheckingAccess: Boolean(userId) && (query.isPending || query.isFetching),
    isAccessResolved: !userId || query.isSuccess || query.isError,
  };
}