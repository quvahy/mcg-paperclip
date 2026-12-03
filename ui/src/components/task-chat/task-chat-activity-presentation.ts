import { tUI } from "../../i18n/ui-text";
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Box,
  Clock3,
  Database,
  FileCheck2,
  FilePenLine,
  FileText,
  GitBranch,
  Info,
  ListChecks,
  PackageCheck,
  Search,
  ShieldCheck,
  TerminalSquare,
  Users,
} from "lucide-react";
import type {
  TaskChatMaterializedResourceItem,
  TaskChatProtocolItem,
  TaskChatProviderActivityItem,
  TaskChatWorkspaceChangeItem,
  TaskChatWorkspaceFileItem,
} from "./task-chat-model";
import {
  humanizeToolName,
  isGenericToolName,
  mcpToolIdentity,
  toolActivityPresentation,
  type ToolIcon,
} from "./tool-taxonomy";

export interface TaskChatActivityPresentation {
  icon: ToolIcon;
  runningLabel: string;
  completedLabel: string;
  failedLabel?: string;
  interruptedLabel?: string;
  detail?: string;
}

export function providerNoticeSeverity(item: TaskChatProviderActivityItem): "info" | "warning" | "error" {
  const severity = item.details.find((entry) => entry.label === "Severity")?.value;
  if (item.status === "failed" || severity === "error") return "error";
  return severity === "info" ? "info" : "warning";
}

function providerDetail(item: TaskChatProviderActivityItem, ...labels: string[]): string | undefined {
  return item.details.find((entry) => labels.includes(entry.label))?.value;
}

function meaningfulToolDetail(value: string | undefined): string | undefined {
  if (!value || isGenericToolName(value) || /^tool(?:\s+|_)call\b/i.test(value)) return undefined;
  return value;
}

export function providerActivityPresentation(item: TaskChatProviderActivityItem): TaskChatActivityPresentation {
  const detail = item.summary
    ?? providerDetail(item, "Query", "URL", "Target", "Name", "Reference", "Reason", "Summary");
  switch (item.family) {
    case "research": {
      const action = providerDetail(item, "Action")?.toLowerCase();
      if (action === "open_page") {
        return { icon: Search, runningLabel: tUI("Opening a web page"), completedLabel: tUI("Opened a web page"), failedLabel: tUI("Couldn’t open the web page"), interruptedLabel: tUI("Stopped opening the web page"), detail };
      }
      if (action === "find_in_page") {
        return { icon: Search, runningLabel: tUI("Searching the page"), completedLabel: tUI("Searched the page"), failedLabel: tUI("Page search failed"), interruptedLabel: tUI("Page search stopped"), detail };
      }
      return { icon: Search, runningLabel: tUI("Searching the web"), completedLabel: tUI("Searched the web"), failedLabel: tUI("Web search failed"), interruptedLabel: tUI("Web search stopped"), detail };
    }
    case "tool_execution": {
      const name = providerDetail(item, "Name");
      const target = providerDetail(item, "Target");
      const progress = providerDetail(item, "Progress");
      const tool = toolActivityPresentation({
        name,
        transport: providerDetail(item, "Transport"),
        namespace: providerDetail(item, "Namespace"),
        operation: providerDetail(item, "Operation"),
        target,
        progress,
      });
      const boundedActivity = meaningfulToolDetail(item.summary)
        ?? meaningfulToolDetail(progress)
        ?? meaningfulToolDetail(target);
      const activityIsIdentity = Boolean(
        boundedActivity && name && humanizeToolName(boundedActivity) === humanizeToolName(name),
      );
      const technicalName = name ? mcpToolIdentity(name)?.name ?? name : tool.displayName;
      const source = tool.sourceLabel
        ? `${tool.sourceLabel} · ${technicalName}`
        : name && !isGenericToolName(name) && humanizeToolName(name) !== tool.runningLabel.replace(/^Running /, "")
          ? name
          : undefined;
      return {
        icon: tool.icon,
        runningLabel: tool.runningLabel,
        completedLabel: tool.completedLabel,
        failedLabel: tool.failedLabel,
        interruptedLabel: tool.interruptedLabel,
        detail: [activityIsIdentity ? undefined : boundedActivity, source].filter(Boolean).join(" · ") || undefined,
      };
    }
    case "plan":
      return { icon: ListChecks, runningLabel: tUI("Updating the plan"), completedLabel: tUI("Updated the plan"), failedLabel: tUI("Plan update failed"), interruptedLabel: tUI("Plan update stopped"), detail };
    case "delegation": {
      const action = providerDetail(item, "Action")?.toLowerCase();
      if (action === "message") return { icon: Users, runningLabel: tUI("Messaging a subagent"), completedLabel: tUI("Messaged a subagent"), failedLabel: tUI("Subagent message failed"), interruptedLabel: tUI("Subagent message stopped"), detail };
      if (action === "resume") return { icon: Users, runningLabel: tUI("Resuming a subagent"), completedLabel: tUI("Resumed a subagent"), failedLabel: tUI("Couldn’t resume the subagent"), interruptedLabel: tUI("Subagent resume stopped"), detail };
      if (action === "close") return { icon: Users, runningLabel: tUI("Closing a subagent"), completedLabel: tUI("Closed a subagent"), failedLabel: tUI("Couldn’t close the subagent"), interruptedLabel: tUI("Subagent close stopped"), detail };
      if (action === "wait") return { icon: Users, runningLabel: tUI("Waiting for subagents"), completedLabel: tUI("Finished waiting for subagents"), failedLabel: tUI("Subagent wait failed"), interruptedLabel: tUI("Stopped waiting for subagents"), detail };
      return { icon: Users, runningLabel: tUI("Starting a subagent"), completedLabel: tUI("Started a subagent"), failedLabel: tUI("Subagent start failed"), interruptedLabel: tUI("Subagent start stopped"), detail };
    }
    case "model_identity":
      return item.eventType === "model.route.changed"
        ? { icon: Bot, runningLabel: tUI("Switching models"), completedLabel: tUI("Switched models"), failedLabel: tUI("Model switch failed"), interruptedLabel: tUI("Model switch stopped"), detail }
        : { icon: Bot, runningLabel: tUI("Verifying the model"), completedLabel: tUI("Verified the model"), failedLabel: tUI("Model verification failed"), interruptedLabel: tUI("Model verification stopped"), detail };
    case "context":
      return { icon: Database, runningLabel: tUI("Compacting context"), completedLabel: tUI("Compacted context"), failedLabel: tUI("Context compaction failed"), interruptedLabel: tUI("Context compaction stopped"), detail };
    case "artifact": {
      const viewed = item.eventType === "artifact.viewed";
      return viewed
        ? { icon: Box, runningLabel: tUI("Viewing an artifact"), completedLabel: tUI("Viewed an artifact"), failedLabel: tUI("Couldn’t view the artifact"), interruptedLabel: tUI("Artifact view stopped"), detail }
        : { icon: Box, runningLabel: tUI("Generating an artifact"), completedLabel: tUI("Generated an artifact"), failedLabel: tUI("Artifact generation failed"), interruptedLabel: tUI("Artifact generation stopped"), detail };
    }
    case "review": {
      const state = providerDetail(item, "State")?.toLowerCase();
      return state === "exited"
        ? { icon: FileCheck2, runningLabel: tUI("Leaving review mode"), completedLabel: tUI("Left review mode"), failedLabel: tUI("Couldn’t leave review mode"), interruptedLabel: tUI("Review-mode change stopped"), detail }
        : { icon: FileCheck2, runningLabel: tUI("Entering review mode"), completedLabel: tUI("Entered review mode"), failedLabel: tUI("Couldn’t enter review mode"), interruptedLabel: tUI("Review-mode change stopped"), detail };
    }
    case "hook":
      return { icon: GitBranch, runningLabel: tUI("Running a hook"), completedLabel: tUI("Ran a hook"), failedLabel: tUI("Hook failed"), interruptedLabel: tUI("Hook stopped"), detail };
    case "memory":
      return { icon: BookOpen, runningLabel: tUI("Checking memory"), completedLabel: tUI("Referenced memory"), failedLabel: tUI("Memory lookup failed"), interruptedLabel: tUI("Memory lookup stopped"), detail };
    case "safety":
      return { icon: ShieldCheck, runningLabel: tUI("Reviewing safety"), completedLabel: tUI("Reviewed safety"), failedLabel: tUI("Safety review failed"), interruptedLabel: tUI("Safety review stopped"), detail };
    case "terminal":
      return { icon: TerminalSquare, runningLabel: tUI("Sending terminal input"), completedLabel: tUI("Sent terminal input"), failedLabel: tUI("Terminal input failed"), interruptedLabel: tUI("Terminal input stopped"), detail };
    case "wait":
      return { icon: Clock3, runningLabel: tUI("Waiting"), completedLabel: tUI("Finished waiting"), failedLabel: tUI("Wait failed"), interruptedLabel: tUI("Wait stopped"), detail };
    case "provider_notice":
      return { icon: providerNoticeSeverity(item) === "info" ? Info : AlertTriangle, runningLabel: tUI("Provider notice"), completedLabel: tUI("Provider notice"), failedLabel: tUI("Provider error"), interruptedLabel: tUI("Provider notice"), detail };
  }
}

function workspaceChangePresentation(item: TaskChatWorkspaceChangeItem): TaskChatActivityPresentation {
  const count = item.totals.files || item.files.length;
  const detail = count > 0 ? `${count} ${count === 1 ? "file" : "files"}` : undefined;
  return { icon: FilePenLine, runningLabel: tUI("Editing files"), completedLabel: tUI("Edited files"), detail };
}

function workspaceFilePresentation(item: TaskChatWorkspaceFileItem): TaskChatActivityPresentation {
  return {
    icon: FileText,
    runningLabel: tUI("Referencing a file"),
    completedLabel: tUI("Referenced a file"),
    detail: item.line == null ? item.path : `${item.path}:${item.line}`,
  };
}

function resourcePresentation(item: TaskChatMaterializedResourceItem): TaskChatActivityPresentation {
  return {
    icon: item.resourceKind === "document" ? FileText : PackageCheck,
    runningLabel: tUI("Saving a resource"),
    completedLabel: item.resourceKind === "document" ? "Added a document" : "Added a deliverable",
    detail: item.title,
  };
}

export function protocolActivityPresentation(item: TaskChatProtocolItem): TaskChatActivityPresentation | null {
  switch (item.surface) {
    case "provider_activity": return providerActivityPresentation(item);
    case "workspace_change": return workspaceChangePresentation(item);
    case "workspace_file": return workspaceFilePresentation(item);
    case "resource": return resourcePresentation(item);
    case "runtime_request":
    case "run_result":
    case "run_terminal":
      return null;
  }
}

export function protocolActivityIsRunning(item: TaskChatProtocolItem): boolean {
  if (item.surface === "provider_activity") return item.status === "running";
  if (item.surface === "workspace_change") return !item.complete;
  return false;
}

export function protocolActivityLabel(item: TaskChatProtocolItem, presentation: TaskChatActivityPresentation): string {
  if (item.surface !== "provider_activity") {
    return protocolActivityIsRunning(item) ? presentation.runningLabel : presentation.completedLabel;
  }
  if (item.status === "failed") return presentation.failedLabel ?? `${presentation.completedLabel} · failed`;
  if (item.status === "interrupted") return presentation.interruptedLabel ?? `${presentation.completedLabel} · interrupted`;
  return item.status === "running" ? presentation.runningLabel : presentation.completedLabel;
}
