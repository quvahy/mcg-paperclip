import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Outlet, Navigate, useLocation } from "@/lib/router";
import { agentsApi } from "@/api/agents";
import { agentRouteRef } from "@/lib/utils";
import { accessApi } from "@/api/access";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { PaperclipLoading } from "./AnimatedPaperclipIcon";

/** Restrict destinations while retaining the native shell, pages and dialogs. */
export function ManagerAccessGate() {
  const { companies, selectedCompanyId, setSelectedCompanyId, loading } = useCompany();
  const { pathname } = useLocation();
  const access = useQuery({ queryKey: queryKeys.access.currentBoardAccess, queryFn: accessApi.getCurrentBoardAccess });
  const prefix = pathname.split("/")[1]?.toUpperCase();
  const company = companies.find(c => c.issuePrefix.toUpperCase() === prefix) ?? companies.find(c => c.id === selectedCompanyId) ?? companies[0];
  const manager = !access.data?.isInstanceAdmin && access.data?.memberships?.some(m => m.companyId === company?.id && m.status === "active" && m.membershipRole === "manager");
  const roster = useQuery({ queryKey: queryKeys.agents.list(company?.id ?? "pending"), queryFn: () => agentsApi.list(company!.id), enabled: Boolean(manager && company) });
  useEffect(() => {
    if (manager && company && company.id !== selectedCompanyId) setSelectedCompanyId(company.id, { source: "route_sync" });
  }, [manager, company, selectedCompanyId, setSelectedCompanyId]);
  if (access.isPending || loading) return <PaperclipLoading />;
  if (access.isError) return <div role="alert" className="p-6">Не удалось проверить права. <Button onClick={() => void access.refetch()}>Повторить</Button></div>;
  if (!manager || !company) return <Outlet />;
  const base = `/${company.issuePrefix}`;
  const path = pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname;
  const agent = path.match(/^\/agents\/([^/]+)(?:\/([^/]+))?$/);
  if (agent && !["all", "active", "paused", "error", "builtin", "new"].includes(agent[1])) {
    const selectedAgent = roster.data?.find(item => item.id === agent[1] || agentRouteRef(item) === agent[1]);
    if (roster.isPending) return <PaperclipLoading />;
    return <Navigate to={selectedAgent ? `${base}/issues?assignee=${encodeURIComponent(`agent:${selectedAgent.id}`)}` : `${base}/agents/all`} replace />;
  }
  const allowed = /^\/(issues|tasks)(?:\/(?:all|active|backlog|done|recent|[^/]+))?$/.test(path)
    || /^\/projects(?:\/[^/]+(?:\/(?:issues(?:\/[^/]+)?|workspaces))?)?$/.test(path)
    || /^\/agents(?:\/(?:all|active|paused|error|builtin))?$/.test(path)
    || /^\/chats(?:\/[^/]+)?$/.test(path)
    || path === "/workspaces";
  if (!allowed) return <Navigate to={`${base}/issues`} replace />;
  return <Outlet />;
}
