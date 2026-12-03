import { and, eq, isNull, or, sql } from "drizzle-orm";
import { chatConversations, chatEndpoints, chatMessageLinks, heartbeatRuns, issueComments, issues, runIdentityContexts, type Db } from "@paperclipai/db";
import type { ChatProvider } from "@paperclipai/shared";
import { forbidden } from "../../errors.js";
import { boundRunIssueId, boundRunIssueIdSql } from "../run-task-binding.js";

type Run = Pick<typeof heartbeatRuns.$inferSelect,
  "id" | "companyId" | "agentId" | "responsibleUserId" | "activeIdentityContextId" | "nativeIssueId" | "issueId" | "contextSnapshot">;
type Context = typeof runIdentityContexts.$inferSelect;

export async function chatRunSourceMessageId(db: Db, run: Run, options: { context?: Context | null; allowLegacyWakeComment?: boolean; provider?: ChatProvider; allowBoardDelegation?: boolean } = {}): Promise<string | null> {
  let legacyMessageId = options.allowLegacyWakeComment && typeof run.contextSnapshot?.wakeCommentId === "string"
    ? run.contextSnapshot.wakeCommentId : null;
  if (!run.activeIdentityContextId) {
    return legacyMessageId;
  }
  let origin = options.context ?? (await db.select().from(runIdentityContexts).where(and(
    eq(runIdentityContexts.id, run.activeIdentityContextId),
    eq(runIdentityContexts.runId, run.id),
    eq(runIdentityContexts.companyId, run.companyId),
    eq(runIdentityContexts.status, "accepted"),
  )).limit(1))[0];
  if (!origin || origin.id !== run.activeIdentityContextId || origin.runId !== run.id ||
      origin.companyId !== run.companyId || origin.status !== "accepted" ||
      origin.responsibleUserId !== run.responsibleUserId) {
    throw forbidden("Chat requester provenance changed");
  }
  const seen = new Set<string>();
  let acceptedMessageSeen = false;
  while (true) {
    if (origin.messageId) {
      acceptedMessageSeen = true;
      if (!options.provider) return origin.messageId;
      const [link] = await db.select({ issueId: chatConversations.issueId, provider: chatEndpoints.provider }).from(chatMessageLinks)
        .innerJoin(chatConversations, and(eq(chatConversations.id, chatMessageLinks.conversationId), eq(chatConversations.companyId, run.companyId)))
        .innerJoin(chatEndpoints, and(eq(chatEndpoints.id, chatConversations.endpointId), eq(chatEndpoints.companyId, run.companyId)))
        .where(and(eq(chatMessageLinks.companyId, run.companyId), eq(chatMessageLinks.commentId, origin.messageId), eq(chatMessageLinks.direction, "inbound"))).limit(1);
      if (link) {
        if (link.issueId !== boundRunIssueId(run)) throw forbidden("Chat request belongs to another task");
        if (link.provider !== options.provider) return null;
        return origin.messageId;
      }
      const [message] = await db.select({ authorUserId: issueComments.authorUserId }).from(issueComments).where(and(
        eq(issueComments.id, origin.messageId), eq(issueComments.companyId, run.companyId),
        eq(issueComments.issueId, boundRunIssueId(run) ?? "00000000-0000-0000-0000-000000000000"),
        or(eq(issueComments.authorType, "user"), and(isNull(issueComments.authorType), isNull(issueComments.authorAgentId))),
        isNull(issueComments.deletedAt),
      )).limit(1);
      if (!run.responsibleUserId || message?.authorUserId !== run.responsibleUserId) throw forbidden("Chat requester provenance changed");
      // This verified board message may continue its same-user channel history,
      // but its own wake metadata is not the earlier channel request.
      legacyMessageId = null;
    }
    if (!origin.parentContextId) return legacyMessageId;
    if (seen.has(origin.id)) throw forbidden("Chat source provenance could not be verified");
    seen.add(origin.id);
    const [parent] = await db.select().from(runIdentityContexts).where(and(
      eq(runIdentityContexts.id, origin.parentContextId),
      eq(runIdentityContexts.companyId, run.companyId),
      eq(runIdentityContexts.status, "accepted"),
    )).limit(1);
    if (!parent) throw forbidden("Chat requester provenance changed");
    if (parent.responsibleUserId !== run.responsibleUserId) {
      if (acceptedMessageSeen) return null;
      throw forbidden("Chat requester provenance changed");
    }
    const [sourceRun] = await db.select({
      id: heartbeatRuns.id,
      agentId: heartbeatRuns.agentId,
      companyId: heartbeatRuns.companyId,
      nativeIssueId: heartbeatRuns.nativeIssueId,
      issueId: boundRunIssueIdSql(),
      responsibleUserId: heartbeatRuns.responsibleUserId,
      contextSnapshot: heartbeatRuns.contextSnapshot,
    }).from(heartbeatRuns).where(and(
      eq(heartbeatRuns.id, parent.runId),
      eq(heartbeatRuns.companyId, run.companyId),
    )).limit(1);
    const issueId = boundRunIssueId(run);
    if (sourceRun && issueId && sourceRun.issueId === issueId &&
        sourceRun.agentId !== run.agentId && origin.cause === "native_completion_review" &&
        options.provider === "github" && options.allowBoardDelegation &&
        run.responsibleUserId && sourceRun.responsibleUserId === run.responsibleUserId) {
      // The review handoff does not carry the worker's guest connection.
      return null;
    }
    if (sourceRun && issueId && sourceRun.issueId !== issueId &&
        options.provider === "github" && options.allowBoardDelegation &&
        (origin.cause === "issue_assigned" || origin.cause === "issue_blockers_resolved" ||
          origin.cause === "issue_commented") &&
        run.responsibleUserId &&
        sourceRun.responsibleUserId === run.responsibleUserId && sourceRun.issueId) {
      // Board assignment and dependency wakeups carry task attribution without channel grants.
      const [child] = await db.select({ id: issues.id }).from(issues).where(and(
        eq(issues.id, issueId),
        eq(issues.companyId, run.companyId),
        eq(issues.parentId, sourceRun.issueId),
      )).limit(1);
      const parentOrigin = child ? await chatRunSourceMessageId(db, {
        ...sourceRun, activeIdentityContextId: parent.id,
      }, { context: parent, allowLegacyWakeComment: true }) : null;
      if (child && parentOrigin === null) {
        const [boardTask] = await db.select({ id: issues.id }).from(issues).where(and(
          eq(issues.id, sourceRun.issueId),
          eq(issues.companyId, run.companyId),
          eq(issues.createdByUserId, run.responsibleUserId),
          isNull(issues.createdByAgentId),
        )).limit(1);
        if (boardTask) return null;
      }
      if (parentOrigin) {
        const [boardMessage] = await db.select({ id: issueComments.id }).from(issueComments).where(and(
          eq(issueComments.id, parentOrigin),
          eq(issueComments.companyId, run.companyId),
          eq(issueComments.issueId, sourceRun.issueId),
          eq(issueComments.authorUserId, run.responsibleUserId),
          or(eq(issueComments.authorType, "user"), and(isNull(issueComments.authorType), isNull(issueComments.authorAgentId))),
          isNull(issueComments.deletedAt),
          sql`not exists (select 1 from ${chatMessageLinks}
            where ${chatMessageLinks.companyId} = ${run.companyId}
              and ${chatMessageLinks.commentId} = ${issueComments.id}
              and ${chatMessageLinks.direction} = 'inbound')`,
        )).limit(1);
        if (boardMessage) return null;
      }
    }
    if (!sourceRun || sourceRun.agentId !== run.agentId || !issueId || sourceRun.issueId !== issueId) {
      throw forbidden("Chat tools cannot be inherited by another task");
    }
    const wakeCommentId = sourceRun.contextSnapshot?.wakeCommentId;
    if (options.allowLegacyWakeComment && sourceRun.responsibleUserId === run.responsibleUserId &&
        typeof wakeCommentId === "string") legacyMessageId ??= wakeCommentId;
    origin = parent;
  }
}
