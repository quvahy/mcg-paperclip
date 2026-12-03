import { i18n } from "./index";

/** UI copy only: API identifiers, commands and user content remain unchanged. */
export function tUI(message: string, values: Record<string, unknown> = {}): string {
  return i18n.t(message, {
    ...values,
    ns: "ui",
    keySeparator: false,
    nsSeparator: false,
    defaultValue: message,
  });
}

export function uiLocale(): string {
  return i18n.resolvedLanguage?.startsWith("ru") ? "ru-RU" : "en-US";
}

const systemEnumLabels: Record<string, string> = {
  pending_approval: "Pending approval", terminated: "Terminated", planned: "Planned", starting: "Starting", preparing: "Preparing", ready: "Ready", ceo: "CEO", cto: "CTO", cmo: "CMO", cfo: "CFO", security: "Security", engineer: "Engineer", designer: "Designer", pm: "PM", qa: "QA", devops: "DevOps", researcher: "Researcher", general: "General",
  todo: "Todo", in_progress: "In progress", in_review: "In review", backlog: "Backlog", blocked: "Blocked", done: "Done", cancelled: "Cancelled", canceled: "Cancelled", queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed", timed_out: "Timed out", interrupted: "Interrupted", active: "Active", idle: "Idle", paused: "Paused", pending: "Pending", approved: "Approved", rejected: "Rejected", archived: "Archived", draft: "Draft", completed: "Completed", error: "Error", success: "Success", unknown: "Unknown", owner: "Owner", admin: "Admin", operator: "Operator", manager: "Manager", viewer: "Viewer", critical: "Critical", urgent: "Urgent", high: "High", medium: "Medium", low: "Low", public: "Public", private: "Private", open: "Open", closed: "Closed", standard: "Standard", fast: "Fast", thorough: "Thorough",
};

export function tEnum(value: string | number | null | undefined): string | number {
  if (typeof value === "number") return value;
  if (!value) return "";
  if (!i18n.resolvedLanguage?.startsWith("ru")) return value;
  // Only known system enums are localized; custom values remain user content.
  return systemEnumLabels[value] ? tUI(systemEnumLabels[value], /^(ceo|cto|cmo|cfo|security|engineer|designer|pm|qa|devops|researcher|general)$/.test(value) ? { context: "agentRole" } : {}) : value;
}
