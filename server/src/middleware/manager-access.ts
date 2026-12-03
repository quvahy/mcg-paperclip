import { isManagerRun } from "../services/manager-run-policy.js";
import type { RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { issues, issueAttachments, agents, projects, type Db } from "@paperclipai/db";
import { isUuidLike } from "@paperclipai/shared";
import { forbidden } from "../errors.js";
import { assertManagerRequest, managerPath, managerPayloadAllowed, managerRequestAllowed, managerResponse } from "../lib/manager-access.js";

export function managerAccessMiddleware(db: Db): RequestHandler {
  return async (req, res, next) => {
    try {
      if (/^\/api\//i.test(req.originalUrl) && req.actor.type === "agent" && req.actor.runId && req.actor.companyId && await isManagerRun(db, { companyId: req.actor.companyId, runId: req.actor.runId, agentId: req.actor.agentId ?? undefined })) {
        const path = managerPath(req);
        if (!managerRequestAllowed(req.method, path) || !managerPayloadAllowed(req.method, path, req.body)) throw forbidden("Manager run cannot access internal configuration or files");
        const json = res.json.bind(res);
        res.json = body => json(res.statusCode < 400 ? managerResponse(path, body) : body);
        return next();
      }
      if (!/^\/api\//i.test(req.originalUrl) || req.actor.type !== "board" || req.actor.isInstanceAdmin || req.actor.source === "local_implicit") return next();
      const memberships = req.actor.memberships?.filter(m => m.status === "active") ?? [];
      if (!memberships.some(m => m.membershipRole === "manager")) return next();
      const path = managerPath(req);
      // Personal session operations remain under the native auth handler.
      if (/^\/auth\/(get-session|sign-out|sign-in\/email|update-user|change-password)$/.test(path)) return next();
      let companyId = path.match(/^\/companies\/([^/]+)/)?.[1];
      const issueId = path.match(/^\/issues\/([^/]+)/)?.[1];
      if (issueId) {
        const [issue] = await db.select({ companyId: issues.companyId }).from(issues)
          .where(isUuidLike(issueId) ? eq(issues.id, issueId) : eq(issues.identifier, issueId.toUpperCase())).limit(1);
        companyId = issue?.companyId;
      }
      const attachmentId = path.match(/^\/attachments\/([^/]+)\/content$/)?.[1];
      if (attachmentId && isUuidLike(attachmentId)) {
        const [attachment] = await db.select({ companyId: issueAttachments.companyId }).from(issueAttachments)
          .where(eq(issueAttachments.id, attachmentId)).limit(1);
        companyId = attachment?.companyId;
      }
      const agentId = path.match(/^\/agents\/([^/]+)/)?.[1];
      const projectId = path.match(/^\/projects\/([^/]+)/)?.[1];
      if (agentId && isUuidLike(agentId)) {
        const [agent] = await db.select({ companyId: agents.companyId }).from(agents).where(eq(agents.id, agentId)).limit(1);
        companyId = agent?.companyId;
      }
      if (projectId && isUuidLike(projectId)) {
        const [project] = await db.select({ companyId: projects.companyId }).from(projects).where(eq(projects.id, projectId)).limit(1);
        companyId = project?.companyId;
      }
      if (!companyId && !managerRequestAllowed(req.method, path)) throw forbidden("Manager access is limited to tasks and chats");
      const isManager = companyId ? memberships.some(m => m.companyId === companyId && m.membershipRole === "manager")
        : memberships.every(m => m.membershipRole === "manager");
      if (isManager) {
        if (!managerRequestAllowed(req.method, path) || !managerPayloadAllowed(req.method, path, req.body)) throw forbidden("Manager access is limited to tasks and chats");
        res.locals.managerCompanyId = companyId ?? true;
      }
      if (companyId) assertManagerRequest(req, companyId);
      const json = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode < 400) {
          if (path === "/companies" && Array.isArray(body)) {
            body = body.map(company => memberships.some(m => m.companyId === company.id && m.membershipRole === "manager") ? managerResponse(`/companies/${company.id}`, company) : company);
          } else if (res.locals.managerCompanyId) body = managerResponse(path, body);
        }
        return json(body);
      };
      return next();
    } catch (error) { return next(error); }
  };
}
