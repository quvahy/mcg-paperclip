import { useContext } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import { accessApi } from "@/api/access";
import { queryKeys } from "@/lib/queryKeys";

let detachedClient: QueryClient | null = null;

/** Observe the access gate's role snapshot without another identity request. */
export function useManagerRole(companyId?: string | null): boolean {
  const client = useContext(QueryClientContext);
  const { data } = useQuery({ queryKey: queryKeys.access.currentBoardAccess, queryFn: accessApi.getCurrentBoardAccess, enabled: false }, client ?? (detachedClient ??= new QueryClient()));
  if (data?.isInstanceAdmin) return false;
  const memberships = data?.memberships?.filter(m => m.status === "active") ?? [];
  return companyId ? memberships.some(m => m.companyId === companyId && m.membershipRole === "manager")
    : memberships.length > 0 && memberships.every(m => m.membershipRole === "manager");
}
