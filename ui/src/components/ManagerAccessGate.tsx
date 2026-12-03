import { tUI, tEnum } from "../i18n/ui-text";
import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, Navigate, useLocation, useNavigate } from "@/lib/router";
import { accessApi } from "@/api/access";
import { api } from "@/api/client";
import { authApi } from "@/api/auth";
import { issuesApi } from "@/api/issues";
import { healthApi } from "@/api/health";
import { useCompany } from "@/context/CompanyContext";
import { useCompanyLiveEvent } from "@/context/LiveUpdatesProvider";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectPopover } from "@/components/ui/select";
import { PaperclipLoading } from "./AnimatedPaperclipIcon";
const IssueChatThread = lazy(() => import("./IssueChatThread").then(module => ({ default: module.IssueChatThread })));
import { DevModeIndicator } from "./DevModeIndicator";

type Participant = { id: string; name: string; status: string };

export function ManagerAccessGate() {
  const { companies, selectedCompanyId, setSelectedCompanyId, loading } = useCompany();
  const { pathname } = useLocation();
  const access = useQuery({ queryKey: queryKeys.access.currentBoardAccess, queryFn: accessApi.getCurrentBoardAccess });
  const prefix = pathname.split("/")[1]?.toUpperCase();
  const company = companies.find(c => c.issuePrefix.toUpperCase() === prefix) ?? companies.find(c => c.id === selectedCompanyId) ?? companies[0];
  const manager = !access.data?.isInstanceAdmin && access.data?.memberships?.some(m => m.companyId === company?.id && m.status === "active" && m.membershipRole === "manager");
  useEffect(() => {
    if (manager && company && company.id !== selectedCompanyId) setSelectedCompanyId(company.id, { source: "route_sync" });
  }, [manager, company, selectedCompanyId, setSelectedCompanyId]);
  if (access.isPending || loading) return <PaperclipLoading />;
  if (access.isError) return <div role="alert" className="p-6">Не удалось проверить права. <Button onClick={() => void access.refetch()}>Повторить</Button></div>;
  if (!manager || !company) return <Outlet />;
  const base = `/${company.issuePrefix}`;
  const taskId = pathname.match(/^\/[^/]+\/issues\/([^/]+)$/)?.[1];
  if (pathname !== `${base}/tasks` && !taskId) return <Navigate to={`${base}/tasks`} replace />;
  return <ManagerWorkspace key={company.id} companyId={company.id} base={base} taskId={taskId} userId={access.data.userId} />;
}

function ManagerWorkspace({ companyId, base, taskId, userId }: { companyId: string; base: string; taskId?: string; userId: string }) {
  const { companies, setSelectedCompanyId } = useCompany();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [agentId, setAgentId] = useState("");
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const tasks = useQuery({ queryKey: queryKeys.issues.list(companyId), queryFn: () => issuesApi.list(companyId) });
  const participants = useQuery({ queryKey: ["manager-participants", companyId], queryFn: () => api.get<Participant[]>(`/companies/${companyId}/agents`) });
  const directory = useQuery({ queryKey: ["manager-user-directory", companyId], queryFn: () => accessApi.listUserDirectory(companyId) });
  const health = useQuery({ queryKey: queryKeys.health, queryFn: healthApi.get });
  useCompanyLiveEvent(event => {
    if (event.type !== "activity.logged") return;
    if (String(event.payload.action).startsWith("company_member.")) void client.invalidateQueries({ queryKey: queryKeys.access.currentBoardAccess });
    if (event.payload.entityType === "issue") {
      void client.invalidateQueries({ queryKey: queryKeys.issues.list(companyId) });
      if (taskId && event.payload.entityId === taskId) {
        void client.invalidateQueries({ queryKey: queryKeys.issues.comments(taskId) });
        void client.invalidateQueries({ queryKey: queryKeys.issues.interactions(taskId) });
        void client.invalidateQueries({ queryKey: queryKeys.issues.attachments(taskId) });
      }
    }
  });
  const create = useMutation({
    mutationFn: () => issuesApi.create(companyId, { title: title.trim(), status: "backlog", ...(agentId ? { assigneeAgentId: agentId } : {}) }),
    onSuccess: issue => { setCreating(false); setTitle(""); void client.invalidateQueries({ queryKey: queryKeys.issues.list(companyId) }); navigate(`${base}/issues/${issue.id}`); },
  });
  const error = tasks.error ?? participants.error ?? directory.error ?? create.error;
  return <div className="flex h-dvh flex-col bg-background text-foreground">
    <DevModeIndicator backendDev={health.data?.development} />
    <header className="flex flex-wrap items-center gap-3 border-b p-3">
      <span className="text-sm">Компания</span>
      <SelectPopover aria-label="Компания" className="w-auto" value={companyId} onValueChange={value => {
        const company = companies.find(c => c.id === value);
        if (company) { setSelectedCompanyId(company.id, { source: "manual" }); navigate(`/${company.issuePrefix}/tasks`); }
      }} options={companies.map(c => ({ value: c.id, label: c.name }))} />
      <span className="text-sm text-muted-foreground">{tUI("Manager")}</span>
      <Button onClick={() => setCreating(v => !v)}>Новая задача</Button>
      <Button variant="ghost" className="ml-auto" onClick={async () => { await authApi.signOut(); client.clear(); window.location.assign("/auth"); }}>Выйти</Button>
    </header>
    {error && <div role="alert" className="p-3 text-destructive">{error.message} <Button variant="outline" onClick={() => void client.invalidateQueries()}>Повторить</Button></div>}
    {creating && <form className="flex flex-wrap items-end gap-3 border-b p-3" onSubmit={e => { e.preventDefault(); if (title.trim()) create.mutate(); }}>
      <div className="min-w-48 flex-1"><Label htmlFor="manager-task-title">Название задачи</Label><Input id="manager-task-title" value={title} onChange={e => setTitle(e.target.value)} required /></div>
      <div><span className="text-sm">Исполнитель</span><SelectPopover aria-label="Исполнитель" value={agentId} onValueChange={setAgentId}
        options={[{ value: "", label: "Без исполнителя" }, ...(participants.data?.filter(a => a.status !== "terminated").map(a => ({ value: a.id, label: a.name })) ?? [])]} /></div>
      <Button disabled={!title.trim() || create.isPending} type="submit">Создать</Button>
    </form>}
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="flex max-h-60 w-full shrink-0 flex-col overflow-auto border-b md:max-h-none md:w-72 md:border-r md:border-b-0" aria-label="Задачи компании">
        <div className="p-3"><Input aria-label="Поиск задач" placeholder="Поиск задач" value={search} onChange={e => setSearch(e.target.value)} /></div>
        {tasks.isPending && <PaperclipLoading />}
        {tasks.data?.filter(t => `${t.identifier} ${t.title}`.toLowerCase().includes(search.toLowerCase())).map(t => <Button key={t.id} variant={taskId === t.id ? "secondary" : "ghost"} className="h-auto justify-start whitespace-normal rounded-none px-3 py-3 text-left" onClick={() => navigate(`${base}/issues/${t.id}`)}>
          <span><span className="block text-xs text-muted-foreground">{t.identifier} · {tEnum(t.status)}</span>{t.title}</span>
        </Button>)}
        {tasks.data?.length === 0 && <p className="p-3 text-sm text-muted-foreground">Задач пока нет</p>}
      </aside>
      <main className="min-h-0 min-w-0 flex-1 overflow-auto">
        {taskId ? <ManagerTask key={taskId} companyId={companyId} taskId={taskId} userId={userId} participants={participants.data ?? []} userNames={new Map(directory.data?.users.map(u => [u.principalId, u.user?.name ?? u.principalId]))} /> : <p className="p-6 text-muted-foreground">Выберите задачу или создайте новую</p>}
      </main>
    </div>
  </div>;
}

function ManagerTask({ companyId, taskId, userId, participants, userNames }: { companyId: string; taskId: string; userId: string; participants: Participant[]; userNames: Map<string, string> }) {
  const client = useQueryClient();
  const task = useQuery({ queryKey: queryKeys.issues.detail(taskId), queryFn: () => issuesApi.get(taskId) });
  const comments = useQuery({ queryKey: queryKeys.issues.comments(taskId), queryFn: () => issuesApi.listComments(taskId, { order: "asc" }) });
  const interactions = useQuery({ queryKey: queryKeys.issues.interactions(taskId), queryFn: () => issuesApi.listInteractions(taskId) });
  const attachments = useQuery({ queryKey: queryKeys.issues.attachments(taskId), queryFn: () => issuesApi.listAttachments(taskId) });
  async function refresh() { await client.invalidateQueries({ queryKey: ["issues"] }); }
  const error = task.error ?? comments.error ?? interactions.error ?? attachments.error;
  if (error) return <div role="alert" className="p-6">{error.message} <Button onClick={() => void refresh()}>Повторить</Button></div>;
  if (task.isPending || comments.isPending) return <PaperclipLoading />;
  return <div className="mx-auto flex h-full max-w-5xl flex-col px-4">
    <div className="shrink-0 border-b py-4"><h1 className="text-lg font-semibold">{task.data?.title}</h1><p className="text-sm text-muted-foreground">{task.data?.identifier} · {tEnum(task.data?.status)}</p>{task.data?.description && <p className="mt-2 whitespace-pre-wrap text-sm">{task.data.description}</p>}</div>
    <Suspense fallback={<PaperclipLoading />}><IssueChatThread comments={comments.data ?? []} interactions={interactions.data ?? []} attachments={attachments.data ?? []}
      issueId={taskId} companyId={companyId} issueStatus={task.data?.status} currentUserId={userId}
      issueAssigneeAgentId={task.data?.assigneeAgentId} agentNameMap={new Map(participants.map(a => [a.id, a.name]))} userLabelMap={userNames}
      draftKey={`manager:${userId}:${taskId}`} enableReassign={false} enableLiveTranscriptPolling={false}
      onAdd={async (body, reopen, _reassignment, attachmentIds, clientRequestId) => {
        await issuesApi.addComment(taskId, body, reopen, undefined, attachmentIds, clientRequestId); await refresh();
      }}
      onAttachImage={async file => { const attachment = await issuesApi.uploadAttachment(companyId, taskId, file); await client.invalidateQueries({ queryKey: queryKeys.issues.attachments(taskId) }); return attachment; }}
      onSubmitInteractionAnswers={async (interaction, answers) => { await issuesApi.respondToInteraction(taskId, interaction.id, { answers }); await refresh(); }}
      onRejectInteraction={async (interaction, reason) => { await issuesApi.rejectInteraction(taskId, interaction.id, reason); await refresh(); }}
      onCancelInteraction={async (interaction) => { await issuesApi.cancelInteraction(taskId, interaction.id); await refresh(); }}
      onSkipInteraction={async (interaction) => { await issuesApi.skipInteraction(taskId, interaction.id); await refresh(); }}
    /></Suspense>
  </div>;
}
