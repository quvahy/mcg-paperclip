import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { agents, authUsers, companies, companyMemberships, createDb, heartbeatRuns, issues } from "@paperclipai/db";
import { startEmbeddedPostgresTestDatabase } from "../__tests__/helpers/embedded-postgres.js";
import { PaperclipRunnerToolAuthority } from "./native-runtime/paperclip-runner-tool-authority.js";
import { isManagerRun, managerExecutionAgent, managerToolAllowed } from "./manager-run-policy.js";

describe("Manager run security policy", () => {
  let temporary: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  beforeAll(async () => { temporary = await startEmbeddedPostgresTestDatabase("manager-run-policy-"); db = createDb(temporary.connectionString); });
  afterAll(async () => { await temporary?.cleanup(); });
  it("binds restriction to persisted membership, rejects guessed tool calls and leaves other roles unchanged", async () => {
    const companyId = randomUUID(), agentId = randomUUID(), issueId = randomUUID(), runId = randomUUID(), userId = randomUUID();
    await db.insert(companies).values({ id: companyId, name: "Manager policy", issuePrefix: "MPL" });
    await db.insert(authUsers).values({ id: userId, name: "Policy user", email: `${userId}@example.invalid`, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(agents).values({ id: agentId, companyId, name: "Test agent", adapterType: "paperclip_runner", status: "active" });
    await db.insert(issues).values({ id: issueId, companyId, title: "Policy test", status: "in_progress", assigneeAgentId: agentId });
    await db.insert(heartbeatRuns).values({ id: runId, companyId, agentId, nativeIssueId: issueId, runtimeMode: "native", status: "running", responsibleUserId: userId, invocationSource: "assignment" });
    await db.update(issues).set({ executionRunId: runId }).where(eq(issues.id, issueId));
    await db.insert(companyMemberships).values({ companyId, principalType: "user", principalId: userId, membershipRole: "manager", status: "active" });
    const binding = { companyId, agentId, issueId, runId };
    expect(await isManagerRun(db, binding)).toBe(true);
    expect(await isManagerRun(db, { ...binding, companyId: randomUUID() })).toBe(false);
    const authority = new PaperclipRunnerToolAuthority(db, { ...binding, managerRestricted: true });
    expect(authority.definitions().some(tool => tool.name === "get_task_context")).toBe(true);
    for (const tool of ["read_agent_instructions", "update_agent_instructions", "get_agent_instruction_history", "restore_agent_instructions", "create_skill", "update_skill", "call_api", "search_api", "workspace_read", "workspace_run", "paperclip_call_assigned_tool", "sheets_read", "prices_query", "seafile_read_file"]) {
      expect(authority.definitions().some(item => item.name === tool), tool).toBe(false);
      await expect(authority.execute({ tool, callId: randomUUID(), arguments: {} })).rejects.toThrow("Менеджер");
    }
    await expect(new PaperclipRunnerToolAuthority(db, binding).execute({ tool: "get_task_context", callId: randomUUID(), arguments: {} })).rejects.toThrow("protected session");
    for (const role of ["owner", "admin", "operator", "viewer", "member"]) {
      await db.update(companyMemberships).set({ membershipRole: role }).where(eq(companyMemberships.principalId, userId));
      expect(await isManagerRun(db, binding), role).toBe(false);
      expect(new PaperclipRunnerToolAuthority(db, binding).definitions().some(tool => tool.name === "read_agent_instructions"), role).toBe(true);
    }
    await db.update(heartbeatRuns).set({ runnerProfileJson: { nativeExecutionInput: { runtimeContext: { prompt: { revision: "mcg-manager-v1" } } } } }).where(eq(heartbeatRuns.id, runId));
    expect(await isManagerRun(db, binding)).toBe(true);
  });
  it("projects a private invocation without changing the stored agent object", () => {
    const agent = { adapterType: "claude_local", adapterConfig: { model: "model", homeMode: "preconfigured" } };
    const protectedAgent = managerExecutionAgent(agent);
    expect(protectedAgent.adapterType).toBe("paperclip_runner");
    expect(protectedAgent.adapterConfig).toMatchObject({ provider: "acpx", acpxAgent: "claude", homeMode: "isolated" });
    expect(agent).toEqual({ adapterType: "claude_local", adapterConfig: { model: "model", homeMode: "preconfigured" } });
    expect(managerToolAllowed("write_document")).toBe(true);
  });
});
