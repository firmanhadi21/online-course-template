import { useAuth } from "@clerk/react";
import {
  getGetCreatorAccessQueryKey,
  useGetCreatorAccess,
} from "@workspace/api-client-react";

export function useCreatorAccess() {
  const { isLoaded, userId } = useAuth();
  const query = useGetCreatorAccess({
    query: {
      queryKey: getGetCreatorAccessQueryKey(),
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
    isCreator: query.data?.isCreator === true,
    isCheckingCreatorAccess:
      Boolean(userId) && (query.isPending || query.isFetching),
    isCreatorAccessResolved: !userId || query.isSuccess || query.isError,
  };
}