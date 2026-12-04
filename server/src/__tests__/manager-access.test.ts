import { describe, expect, it } from "vitest";
import { managerEventPayload, managerPath, managerMayAct, managerMayDelegate, managerPayloadAllowed, managerRequestAllowed, managerResponse, assertManagerRequest } from "../lib/manager-access.js";
import { grantsForHumanRole, normalizeHumanRole } from "../services/company-member-roles.js";
import { HUMAN_COMPANY_MEMBERSHIP_ROLE_LABELS, createCompanyInviteSchema, updateCompanyMemberSchema } from "@paperclipai/shared";

describe("Manager role", () => {
  it("allows only the validated public avatar image route", () => {
    expect(managerRequestAllowed("GET", "/agent-avatars/cap-v1/coral-mint/rest.png")).toBe(true);
    for (const path of ["/agent-avatars/private/file.json", "/agents/id/configuration", "/agents/id/instructions"]) expect(managerRequestAllowed("GET", path)).toBe(false);
    expect(managerRequestAllowed("POST", "/agent-avatars/cap-v1/coral-mint/rest.png")).toBe(false);
  });
  it("normalizes case and escaped route segments before enforcing policy", () => {
    expect(managerPath({ originalUrl: "/API/%63ompanies/C/Agents?x=y" })).toBe("/companies/c/agents");
  });
  it("never broadcasts run logs, plugin payloads or arbitrary event details", () => {
    const payload = { action: "issue.comment_added", entityType: "issue", entityId: "i", prompt: "secret", details: { secret: true } };
    expect(managerEventPayload("activity.logged", payload, "i")).toEqual({ action: payload.action, entityType: "issue", entityId: "i" });
    for (const type of ["heartbeat.run.log", "heartbeat.run.event", "heartbeat.run.progress", "plugin.test"]) expect(managerEventPayload(type, payload, "i")).toBeNull();
    expect(managerEventPayload("activity.logged", { ...payload, entityType: "agent" }, null)).toBeNull();
  });
  it("uses native role normalization and only task assignment grants", () => {
    expect(normalizeHumanRole("manager")).toBe("manager");
    expect(createCompanyInviteSchema.parse({ humanRole: "manager" }).humanRole).toBe("manager");
    expect(updateCompanyMemberSchema.parse({ membershipRole: "manager" }).membershipRole).toBe("manager");
    expect(HUMAN_COMPANY_MEMBERSHIP_ROLE_LABELS.manager).toBe("Manager");
    expect(grantsForHumanRole("manager")).toEqual([{ permissionKey: "tasks:assign", scope: null }]);
  });
  it.each([
    ["GET", "/companies/c/issues"], ["POST", "/companies/c/issues"], ["GET", "/issues/i"],
    ["POST", "/issues/i/comments"], ["GET", "/issues/i/comments"], ["GET", "/companies/c/agents"],
    ["POST", "/companies/c/issues/i/attachments"], ["GET", "/attachments/a/content"],
    ["POST", "/issues/i/interactions/q/respond"], ["GET", "/cli-auth/me"],
    ["GET", "/companies/c/projects"], ["GET", "/projects/p"], ["POST", "/companies/c/projects"], ["PATCH", "/projects/p"], ["GET", "/agents/a"], ["PATCH", "/issues/i"], ["GET", "/issues/i/tree-control/state"],
    ["GET", "/companies/c/resource-memberships/me"], ["PUT", "/companies/c/resource-memberships/me/agents/a"],
  ])("allows native chat request %s %s", (method, path) => expect(managerRequestAllowed(method, path)).toBe(true));
  it.each([
    ["GET", "/companies/c/secrets"], ["GET", "/companies/c/skills"],
    ["POST", "/companies/c/agents"], ["DELETE", "/issues/i"],
    ["GET", "/issues/i/workspace-files"], ["GET", "/heartbeat-runs/r/log"],
    ["GET", "/companies/c/members"], ["GET", "/agents/a/configuration"], ["PATCH", "/agents/a"], ["POST", "/projects/p/workspaces"], ["GET", "/companies/c/artifacts"], ["GET", "/instance/settings"], ["POST", "/issues/i/interactions/q/accept"], ["GET", "/new-api"],
  ])("denies non-chat request %s %s", (method, path) => expect(managerRequestAllowed(method, path)).toBe(false));
  it("rejects configuration and attribution smuggled through task creation or comments", () => {
    expect(managerPayloadAllowed("POST", "/companies/c/issues", { title: "Task", status: "backlog", assigneeAgentId: "a" })).toBe(true);
    for (const key of ["executionPolicy", "assigneeAdapterOverrides", "responsibleUserId", "createdByUserId", "harnessKind"]) {
      expect(managerPayloadAllowed("POST", "/companies/c/issues", { title: "Task", [key]: {} }), key).toBe(false);
    }
    for (const key of ["onBehalfOfUserId", "authorType", "metadata", "presentation", "interrupt", "resume"]) {
      expect(managerPayloadAllowed("POST", "/issues/i/comments", { body: "hello", [key]: "owner" }), key).toBe(false);
    }
    expect(managerPayloadAllowed("POST", "/issues/i/comments", { body: "hello", clientRequestId: "id", attachmentIds: ["a"], reopen: true })).toBe(true);
  });
  it("allows task/project work while denying configuration and privileges in mutations", () => {
    expect(managerRequestAllowed("PUT", "/issues/i/documents/plan")).toBe(true);
    expect(managerPayloadAllowed("PUT", "/issues/i/documents/plan", { format: "markdown", body: "Plan", baseRevisionId: null })).toBe(true);
    expect(managerPayloadAllowed("PUT", "/issues/i/documents/plan", { body: "Plan", createdByUserId: "owner" })).toBe(false);
    expect(managerPayloadAllowed("PATCH", "/issues/i", { assigneeAgentId: "a", projectId: "p", status: "in_progress" })).toBe(true);
    expect(managerPayloadAllowed("POST", "/companies/c/projects", { name: "Project", status: "planned" })).toBe(true);
    expect(managerPayloadAllowed("PUT", "/companies/c/resource-memberships/me/agents/a", { starred: true })).toBe(true);
    for (const key of ["executionPolicy", "assigneeAdapterOverrides", "responsibleUserId", "createdByUserId", "watchdog"]) {
      expect(managerPayloadAllowed("PATCH", "/issues/i", { [key]: {} }), key).toBe(false);
    }
    for (const key of ["workspace", "repositoryIds", "executionWorkspacePolicy", "env", "visibility", "privacyOwnerUserId"]) {
      expect(managerPayloadAllowed("PATCH", "/projects/p", { [key]: {} }), key).toBe(false);
    }
    expect(managerResponse("/projects/p", { id: "p", name: "Project", env: { secret: "value" }, executionWorkspacePolicy: {} })).toEqual({ id: "p", name: "Project", workspaces: [], primaryWorkspace: null });
    expect(managerResponse("/projects/p", { id: "p", workspaces: [{ id: "w", name: "Main", cwd: "/private", runtimeConfig: { secret: true } }] })).toEqual({ id: "p", workspaces: [{ id: "w", name: "Main" }], primaryWorkspace: null });
    expect(managerResponse("/instance/settings/experimental", { enableAgentChat: false, enableStreamlinedUi: true, internalFlag: "private" })).toEqual({ enableAgentChat: false, enableStreamlinedUi: true });
  });
  it("projects data without runtime configuration, grants or internal agent instructions", () => {
    expect(managerResponse("/companies/c/agents", [{ id: "a", name: "Agent", adapterConfig: { prompt: "secret" }, runtimeConfig: {}, permissions: {} }])).toEqual([{ id: "a", name: "Agent" }]);
    expect(managerResponse("/issues/i", { id: "i", title: "Task", executionPolicy: {}, assigneeAdapterOverrides: {} })).toEqual({ id: "i", title: "Task" });
    expect(managerResponse("/issues/i/comments", [{ id: "m", body: "Reply", metadata: { prompt: "secret" } }])).toEqual([{ id: "m", body: "Reply" }]);
  });
  it("enforces the resolved resource company without restricting other memberships", () => {
    const req = { actor: { type: "board", source: "session", memberships: [{ companyId: "a", status: "active", membershipRole: "manager" }, { companyId: "b", status: "active", membershipRole: "operator" }] }, method: "GET", originalUrl: "/api/agents/id/configuration" } as Express.Request;
    expect(() => assertManagerRequest(req, "a")).toThrow("Manager access");
    expect(() => assertManagerRequest(req, "b")).not.toThrow();
  });
  it("rejects project settings after resolving a shortname in mixed company roles", () => {
    const req = { actor: { type: "board", source: "session", memberships: [{ companyId: "a", status: "active", membershipRole: "manager" }, { companyId: "b", status: "active", membershipRole: "operator" }] }, method: "PATCH", originalUrl: "/api/projects/project-name?companyId=a", body: { env: { secret: "value" } } } as Express.Request;
    expect(() => assertManagerRequest(req, "a")).toThrow("Manager access");
    expect(() => assertManagerRequest(req, "b")).not.toThrow();
    req.body = { name: "Project", description: "Ordinary project work" };
    expect(() => assertManagerRequest(req, "a")).not.toThrow();
  });
  it("does not authorize administrative work through delegated agents", () => {
    for (const action of ["agents:configure", "agent_config:read", "agent_instructions:update", "skill_config:update", "tools:manage_connections", "users:invite", "secrets:read"]) {
      expect(managerMayAct(action), action).toBe(false);
      expect(managerMayDelegate(action), action).toBe(false);
    }
    expect(managerMayDelegate("issue:mutate")).toBe(true);
    expect(managerMayDelegate("tools:use")).toBe(true);
    expect(managerMayDelegate("project:write_workspace")).toBe(true);
    expect(managerMayAct("project:write_workspace")).toBe(false);
    expect(managerMayAct("tasks:assign", "existing-task")).toBe(true);
    expect(managerMayAct("issue:mutate", "existing-task")).toBe(true);
    expect(managerMayAct("project:read")).toBe(true);
  });
});

// HTTP input is checked before native schemas add server-owned defaults.
describe("Manager HTTP boundary", () => {
  it("rejects forged input before reaching route handlers and projects successful responses", async () => {
    const { managerAccessMiddleware } = await import("../middleware/manager-access.js");
    const middleware = managerAccessMiddleware({} as never);
    const req = { originalUrl: "/api/companies/c/issues", method: "POST", actor: { type: "board", source: "session", memberships: [{ companyId: "c", membershipRole: "manager", status: "active" }] }, body: { title: "Task", executionPolicy: {} } } as Express.Request;
    const res = { locals: {}, statusCode: 200, json: (body: unknown) => body } as never;
    let error: unknown;
    await middleware(req, res, e => { error = e; });
    expect(error).toBeInstanceOf(Error);
    req.body = { title: "Task", status: "backlog" };
    error = undefined;
    await middleware(req, res, e => { error = e; });
    expect(error).toBeUndefined();
    req.body = { ...req.body, visibility: "open", workMode: "standard", allowDuplicate: false };
    expect(() => assertManagerRequest(req, "c")).not.toThrow();
    expect((res as { json: (body: unknown) => unknown }).json({ id: "i", title: "Task", executionPolicy: { secret: true } })).toEqual({ id: "i", title: "Task" });
  });
});
