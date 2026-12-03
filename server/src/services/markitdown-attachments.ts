import { and, eq } from "drizzle-orm";
import { assets, heartbeatRuns, issueAttachments, issues, type Db } from "@paperclipai/db";
import { MAX_ATTACHMENT_BYTES } from "../attachment-types.js";
import { badRequest, forbidden, notFound } from "../errors.js";
import { getStorageService } from "../storage/index.js";
import { canActorReadAssetContent } from "./asset-content-access.js";
import { authorizationService, type AuthorizationActor } from "./authorization.js";
import { nativeRunKeyScope } from "./native-runtime/native-skill-test-scope.js";
import type { ToolGatewaySession } from "./tool-gateway.js";

export function paperclipAttachmentReference(value: unknown) {
  if (typeof value !== "string") return null;
  return /^(?:(?:https?:\/\/maxcr\.online|http:\/\/(?:127\.0\.0\.1|localhost):3100))?\/api\/(assets|attachments)\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/content(?:\?download=(?:true|1))?$/i.exec(value.trim());
}

export async function markitdownAttachmentArguments(
  db: Db,
  session: ToolGatewaySession,
  endpoint: string,
  tool: string,
  parameters: unknown,
) {
  if (endpoint !== "http://maxcr.online/mcp/markitdown" || tool !== "convert_to_markdown") return parameters;
  if (!parameters || typeof parameters !== "object" || !("uri" in parameters)) return parameters;
  const reference = paperclipAttachmentReference(parameters.uri);
  if (!reference) return parameters;
  if (!session.runId || !session.agentId || !session.issueId || session.gatewayTokenId) {
    throw forbidden("Paperclip attachments require an assigned agent run.");
  }
  const [bound] = await db.select({ run: heartbeatRuns, parentId: issues.parentId })
    .from(heartbeatRuns)
    .innerJoin(issues, and(eq(issues.id, session.issueId), eq(issues.companyId, session.companyId)))
    .where(and(eq(heartbeatRuns.id, session.runId), eq(heartbeatRuns.agentId, session.agentId),
      eq(heartbeatRuns.companyId, session.companyId), eq(heartbeatRuns.issueId, session.issueId),
      eq(heartbeatRuns.status, "running"))).limit(1);
  if (!bound) throw forbidden("Paperclip attachment access requires an active task run.");
  const userId = bound.run.responsibleUserId;
  const actor: AuthorizationActor = {
    type: "agent",
    source: "agent_jwt",
    agentId: session.agentId,
    companyId: session.companyId,
    runId: session.runId,
    onBehalfOfUserId: userId,
    authorizingUserId: userId,
    keyScope: nativeRunKeyScope({ issueId: session.issueId, contextSnapshot: bound.run.contextSnapshot }),
  };
  const [, kind, id] = reference;
  const links = await db.select({ asset: assets, issueId: issueAttachments.issueId })
    .from(issueAttachments)
    .innerJoin(assets, and(eq(assets.id, issueAttachments.assetId), eq(assets.companyId, session.companyId)))
    .where(and(eq(issueAttachments.companyId, session.companyId),
      kind?.toLowerCase() === "assets" ? eq(issueAttachments.assetId, id!) : eq(issueAttachments.id, id!)));
  const link = links.find(({ issueId }) => issueId === session.issueId || issueId === bound.parentId);
  if (!link || !(await authorizationService(db).decide({ actor, action: "issue:read",
    resource: { type: "issue", companyId: session.companyId, issueId: link.issueId },
  })).allowed || !(await canActorReadAssetContent(db, actor, link.asset))) {
    throw notFound("Accessible attachment not found on this task or its parent.");
  }
  const { asset } = link;
  const mime = asset.contentType.split(";", 1)[0]!.trim().toLowerCase();
  if (mime.startsWith("image/")) throw badRequest("Open the image with the visual attachment viewer.");
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) throw badRequest("Invalid attachment media type.");
  if (asset.byteSize > MAX_ATTACHMENT_BYTES) throw badRequest("Attachment exceeds the conversion size limit.");
  const { stream } = await getStorageService().getObject(asset.companyId, asset.objectKey);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_ATTACHMENT_BYTES) throw badRequest("Attachment exceeds the conversion size limit.");
    chunks.push(bytes);
  }
  if (size !== asset.byteSize) throw badRequest("Attachment size differs from its stored metadata.");
  return { ...parameters, uri: `data:${mime};base64,${Buffer.concat(chunks, size).toString("base64")}` };
}
