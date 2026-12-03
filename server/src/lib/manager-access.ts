import type { Request } from "express";
import { forbidden } from "../errors.js";

export function managerMayAct(action: string, issueId?: string | null): boolean {
  return ["issue:read", "issue:comment", "company_scope:read", "agent:read"].includes(action)
    || (action === "tasks:assign" && !issueId);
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
  if (read) return /^\/(health|cli-auth\/me|companies)$/.test(path)
    || /^\/companies\/[^/]+(?:\/(issues|agents|user-directory))?$/.test(path)
    || /^\/issues\/[^/]+(?:\/(comments|attachments|interactions))?$/.test(path)
    || /^\/attachments\/[^/]+\/content$/.test(path);
  if (method !== "POST") return false;
  return /^\/companies\/[^/]+\/issues(?:\/[^/]+\/attachments)?$/.test(path)
    || /^\/issues\/[^/]+\/(comments|attachments|read)$/.test(path)
    || /^\/issues\/[^/]+\/interactions\/[^/]+\/(respond|reject|cancel|skip|dismiss)$/.test(path);
}

export function assertManagerRequest(req: Request, companyId: string) {
  if (req.actor.type !== "board" || req.actor.isInstanceAdmin || req.actor.source === "local_implicit") return;
  const membership = req.actor.memberships?.find(m => m.companyId === companyId && m.status === "active");
  if (membership?.membershipRole !== "manager") return;
  if (!managerRequestAllowed(req.method, managerPath(req))) throw forbidden("Manager access is limited to tasks and chats");
  if (req.res) req.res.locals.managerCompanyId = companyId;
}

export function managerPayloadAllowed(method: string, path: string, body: unknown): boolean {
  if (method !== "POST" || !body || typeof body !== "object" || Array.isArray(body)) return true;
  const data = body as Record<string, unknown>;
  let keys: string[] | undefined;
  if (/^\/companies\/[^/]+\/issues$/.test(path)) {
    keys = ["title", "description", "status", "priority", "assigneeAgentId", "assigneeUserId", "idempotencyKey"];
    if (data.status !== undefined && !["backlog", "todo"].includes(String(data.status))) return false;
  } else if (/\/comments$/.test(path)) keys = ["body", "reopen", "attachmentIds", "clientRequestId"];
  else if (/\/interactions\/[^/]+\/respond$/.test(path)) keys = ["answers", "summaryMarkdown"];
  else if (/\/interactions\/[^/]+\/(reject|cancel|skip)$/.test(path)) keys = ["reason"];
  else if (/\/interactions\/[^/]+\/dismiss$/.test(path)) keys = [];
  return !keys || Object.keys(data).every(key => keys.includes(key));
}

const issueKeys = "id companyId title description status priority identifier parentId assigneeAgentId assigneeUserId createdByAgentId createdByUserId createdAt updatedAt completedAt cancelledAt startedAt visibility".split(" ");
const companyKeys = "id name issuePrefix status logoUrl logoUrlLight logoUrlDark brandColor createdAt updatedAt".split(" ");
const commentKeys = "id companyId issueId authorAgentId authorUserId authorType body clientRequestId createdAt updatedAt".split(" ");
export function managerPick(value: unknown, keys: string[]): unknown {
  if (Array.isArray(value)) return value.map(item => managerPick(item, keys));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)));
}

export function managerResponse(path: string, body: unknown): unknown {
  if (/^\/companies(?:\/[^/]+)?$/.test(path)) return managerPick(body, companyKeys);
  if (/^\/companies\/[^/]+\/agents$/.test(path)) return managerPick(body, ["id", "companyId", "name", "role", "status", "icon", "appearance"]);
  if (/\/comments$/.test(path)) return managerPick(body, commentKeys);
  if (/\/attachments$/.test(path)) return managerPick(body, "id companyId issueId issueCommentId assetId contentType byteSize sha256 originalFilename createdByAgentId createdByUserId createdAt updatedAt contentPath openPath downloadPath".split(" "));
  if (/\/user-directory$/.test(path) && body && typeof body === "object") {
    const data = body as { users?: Array<{ principalId: string; status: string; user: unknown }> };
    return { users: data.users?.map(u => ({ principalId: u.principalId, status: u.status, user: managerPick(u.user, ["id", "name", "image"]) })) ?? [] };
  }
  if (/\/interactions$/.test(path) && Array.isArray(body)) return body.filter(item => item?.kind === "ask_user_questions");
  if (/^\/companies\/[^/]+\/issues$/.test(path) || /^\/issues\/[^/]+$/.test(path)) return managerPick(body, issueKeys);
  if (path === "/health") return { ...managerPick(body, ["status", "deploymentMode", "deploymentExposure", "bootstrapStatus", "authReady", "cloud"]) as object, development: !!(body as { devServer?: { enabled?: boolean } })?.devServer?.enabled };
  return body;
}


export function managerEventPayload(type: string, payload: Record<string, unknown>, issueId: string | null) {
  if (type !== "activity.logged") return null;
  const membershipChange = ["company_member.updated", "company_member.permissions_updated"].includes(String(payload.action));
  if (!issueId && !membershipChange) return null;
  return { action: payload.action, entityType: payload.entityType, entityId: payload.entityId };
}
