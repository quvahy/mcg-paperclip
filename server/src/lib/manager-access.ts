import type { Request } from "express";
import { forbidden } from "../errors.js";

export function managerMayAct(action: string, issueId?: string | null): boolean {
  return ["issue:read", "issue:comment", "issue:mutate", "company_scope:read", "agent:read", "project:read", "tasks:assign"].includes(action);
}

// Delegation permits task execution, never configuration or persistent privileges.
export function managerMayDelegate(action: string): boolean {
  return managerMayAct(action) || ["issue:mutate", "project:read", "project:write_workspace", "agent:wake", "tools:use", "tasks:assign", "tasks:assign_scope"].includes(action);
}

export function managerPath(req: Pick<Request, "originalUrl">): string {
  const path = decodeURIComponent((req.originalUrl ?? "").split("?")[0]).toLowerCase();
  return path.replace(/^\/api(?=\/|$)/, "").replace(/\/$/, "") || "/";
}

export function managerRequestAllowed(method: string, path: string): boolean {
  const read = method === "GET" || method === "HEAD";
  if (read) return /^\/(health|cli-auth\/me|companies|instance\/settings\/experimental|sidebar-preferences\/me)$/.test(path)
    || /^\/companies\/[^/]+(?:\/(issues|agents|projects|goals|labels|user-directory|resource-memberships\/me|sidebar-preferences\/me|primary-agent\/me|chats|live-runs|execution-workspaces))?$/.test(path)
    || /^\/companies\/[^/]+\/chats\/[^/]+$/.test(path)
    || /^\/companies\/[^/]+\/issues\/summaries$/.test(path)
    || /^\/agent-avatars\/cap-v1\/[a-z0-9-]+\/[a-z0-9_-]+\.png$/.test(path)
    || /^\/agents\/[^/]+$/.test(path)
    || /^\/projects\/[^/]+(?:\/workspaces)?$/.test(path)
    || /^\/issues\/[^/]+(?:\/(comments|attachments|interactions|work-products|documents|active-run|live-runs|tree-control-state|queued-comments|activity|runs))?$/.test(path)
    || /^\/issues\/[^/]+\/documents\/[^/]+$/.test(path)
    || /^\/issues\/[^/]+\/tree-control\/state$/.test(path)
    || /^\/(attachments|assets)\/[^/]+\/content$/.test(path);
  if (method === "PUT") return /^\/companies\/[^/]+\/primary-agent\/me$/.test(path)
    || /^\/issues\/[^/]+\/documents\/[^/]+$/.test(path)
    || /^\/companies\/[^/]+\/resource-memberships\/me\/(agents|projects)\/[^/]+$/.test(path)
    || /^\/(companies\/[^/]+\/)?sidebar-preferences\/me$/.test(path);
  if (method === "PATCH") return /^\/(issues|projects)\/[^/]+$/.test(path);
  if (method === "DELETE") return /^\/issues\/[^/]+\/read$/.test(path);
  if (method !== "POST") return false;
  return /^\/companies\/[^/]+\/(issues|projects)(?:\/[^/]+\/attachments)?$/.test(path)
    || /^\/companies\/[^/]+\/chats\/[^/]+$/.test(path)
    || /^\/companies\/[^/]+\/assets\/images$/.test(path)
    || /^\/issues\/[^/]+\/(comments|attachments|read)$/.test(path)
    || /^\/issues\/[^/]+\/interactions\/[^/]+\/(respond|reject|cancel|skip|dismiss)$/.test(path);
}

export function assertManagerRequest(req: Request, companyId: string) {
  if (req.actor.type !== "board" || req.actor.isInstanceAdmin || req.actor.source === "local_implicit") return;
  const membership = req.actor.memberships?.find(m => m.companyId === companyId && m.status === "active");
  if (membership?.membershipRole !== "manager") return;
  const path = managerPath(req);
  if (!managerRequestAllowed(req.method, path) || req.method === "PATCH" && !managerPayloadAllowed(req.method, path, req.body)) throw forbidden("Manager access is limited to tasks, projects and agent conversations");
  if (req.res) req.res.locals.managerCompanyId = companyId;
}

export function managerPayloadAllowed(method: string, path: string, body: unknown): boolean {
  if (!["POST", "PATCH", "PUT"].includes(method)) return true;
  if (body == null) return true;
  if (typeof body !== "object" || Array.isArray(body)) return false;
  const data = body as Record<string, unknown>;
  let keys: string[] = [];
  if (/^\/companies\/[^/]+\/issues$/.test(path) || method === "PATCH" && /^\/issues\/[^/]+$/.test(path)) {
    keys = ["title", "description", "status", "priority", "assigneeAgentId", "assigneeUserId", "projectId", "projectWorkspaceId", "executionWorkspaceId", "parentId", "goalId", "labelIds", "idempotencyKey", "allowDuplicate", "visibility", "workMode", "comment", "commentClientRequestId", "attachmentIds", "blockedByIssueIds"];
    if (data.workMode !== undefined && data.workMode !== "standard") return false;
  } else if (/^\/companies\/[^/]+\/projects$/.test(path) || method === "PATCH" && /^\/projects\/[^/]+$/.test(path)) {
    keys = ["name", "description", "status", "color", "icon", "goalId", "leadAgentId", "leadUserId", "idempotencyKey"];
  } else if (/\/comments$/.test(path)) keys = ["body", "reopen", "attachmentIds", "clientRequestId"];
  else if (/\/interactions\/[^/]+\/respond$/.test(path)) keys = ["answers", "summaryMarkdown"];
  else if (/\/interactions\/[^/]+\/(reject|cancel|skip)$/.test(path)) keys = ["reason"];
  else if (/\/resource-memberships\/me\/(agents|projects)\/[^/]+$/.test(path)) keys = ["state", "starred"];
  else if (/\/sidebar-preferences\/me$/.test(path)) keys = ["orderedIds"];
  else if (/\/primary-agent\/me$/.test(path)) keys = ["primaryAgentId"];
  else if (/\/documents\/[^/]+$/.test(path)) keys = ["title", "format", "body", "changeSummary", "baseRevisionId"];
  else if (/\/attachments$/.test(path)) return true; // Native multipart validation owns file payloads.
  return Object.keys(data).every(key => keys.includes(key));
}

const issueKeys = "id companyId title description status priority identifier parentId assigneeAgentId assigneeUserId createdByAgentId createdByUserId createdAt updatedAt completedAt cancelledAt startedAt visibility projectId projectWorkspaceId executionWorkspaceId goalId labelIds labels conversationAgentId conversationUserId conversationState workMode documentSummaries".split(" ");
const companyKeys = "id name issuePrefix status logoUrl logoUrlLight logoUrlDark brandColor createdAt updatedAt".split(" ");
const commentKeys = "id companyId issueId authorAgentId authorUserId authorType body clientRequestId createdAt updatedAt".split(" ");
export function managerPick(value: unknown, keys: string[]): unknown {
  if (Array.isArray(value)) return value.map(item => managerPick(item, keys));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)));
}

export function managerResponse(path: string, body: unknown): unknown {
  if (/^\/companies(?:\/[^/]+)?$/.test(path)) return managerPick(body, companyKeys);
  if (/^\/companies\/[^/]+\/agents$/.test(path) || /^\/agents\/[^/]+$/.test(path)) return managerPick(body, "id companyId name role title status icon appearance capabilities reportsTo urlKey adapterType createdAt updatedAt".split(" "));
  if (/^\/companies\/[^/]+\/projects$/.test(path) || /^\/projects\/[^/]+$/.test(path)) {
    if (Array.isArray(body)) return body.map(project => managerResponse("/projects/project", project));
    const project = body as Record<string, unknown>;
    if (!project || typeof project !== "object") return body;
    const workspaceKeys = "id companyId projectId name isPrimary createdAt updatedAt".split(" ");
    return {
      ...managerPick(project, "id companyId name urlKey description status color icon goalId goalIds goals leadAgentId leadUserId targetDate createdAt updatedAt archivedAt visibility pausedAt pauseReason issueCount".split(" ")) as object,
      workspaces: managerPick(project.workspaces ?? [], workspaceKeys),
      primaryWorkspace: managerPick(project.primaryWorkspace ?? null, workspaceKeys),
    };
  }
  if (/^\/projects\/[^/]+\/workspaces$/.test(path) || /^\/companies\/[^/]+\/execution-workspaces$/.test(path)) return managerPick(body, "id companyId projectId projectWorkspaceId name status isPrimary createdAt updatedAt".split(" "));
  if (path === "/instance/settings/experimental") return managerPick(body, "enableStreamlinedUi enableCombinedInboxTasks enableAgentChat enableClassicTaskInterface enableIsolatedWorkspaces".split(" "));
  if (/\/(live-runs|active-run|runs)$/.test(path)) return managerPick(body, "id runId companyId issueId agentId agentName agentAppearance runtimeMode adapterType status startedAt finishedAt createdAt".split(" "));
  if (/^\/issues\/[^/]+\/activity$/.test(path)) return managerPick(body, "id companyId actorType actorId action entityType entityId createdAt".split(" "));
  if (/\/comments$/.test(path)) return managerPick(body, commentKeys);
  if (/\/assets\/images$/.test(path)) return managerPick(body, "assetId companyId contentType byteSize originalFilename createdAt contentPath".split(" "));
  if (/\/attachments$/.test(path)) return managerPick(body, "id companyId issueId issueCommentId assetId contentType byteSize sha256 originalFilename createdByAgentId createdByUserId createdAt updatedAt contentPath openPath downloadPath".split(" "));
  if (/\/user-directory$/.test(path) && body && typeof body === "object") {
    const data = body as { users?: Array<{ principalId: string; status: string; user: unknown }> };
    return { users: data.users?.map(u => ({ principalId: u.principalId, status: u.status, user: managerPick(u.user, ["id", "name", "image"]) })) ?? [] };
  }
  if (/\/interactions$/.test(path) && Array.isArray(body)) return body.filter(item => item?.kind === "ask_user_questions");
  if (/^\/companies\/[^/]+\/issues\/summaries$/.test(path) || /^\/companies\/[^/]+\/(issues|chats)$/.test(path) || /^\/companies\/[^/]+\/chats\/[^/]+$/.test(path) || /^\/issues\/[^/]+$/.test(path)) return managerPick(body, issueKeys);
  if (path === "/health") return { ...managerPick(body, ["status", "deploymentMode", "deploymentExposure", "bootstrapStatus", "authReady", "cloud"]) as object, development: !!(body as { devServer?: { enabled?: boolean } })?.devServer?.enabled, devServer: { enabled: !!(body as { devServer?: { enabled?: boolean } })?.devServer?.enabled } };
  return body;
}


export function managerEventPayload(type: string, payload: Record<string, unknown>, issueId: string | null) {
  if (type !== "activity.logged") return null;
  const membershipChange = ["company_member.updated", "company_member.permissions_updated"].includes(String(payload.action));
  if (!issueId && !membershipChange) return null;
  return { action: payload.action, entityType: payload.entityType, entityId: payload.entityId };
}
