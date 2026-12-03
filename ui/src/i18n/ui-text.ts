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
  pending_approval: "Pending approval", terminated: "Terminated", planned: "Planned", starting: "Starting", preparing: "Preparing", ready: "Ready", ceo: "CEO", cto: "CTO", cmo: "CMO", cfo: "CFO", security: "Security", engineer: "Engineer", designer: "Designer", pm: "PM", qa: "QA", devops: "DevOps", researcher: "Researcher", general: "General", added: "added", modified: "modified", deleted: "deleted", renamed: "renamed", allowed: "allowed", denied: "denied", informational: "informational",
  todo: "Todo", in_progress: "In progress", in_review: "In review", backlog: "Backlog", blocked: "Blocked", done: "Done", cancelled: "Cancelled", canceled: "Cancelled", queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed", timed_out: "Timed out", interrupted: "Interrupted", active: "Active", idle: "Idle", paused: "Paused", pending: "Pending", approved: "Approved", rejected: "Rejected", archived: "Archived", draft: "Draft", completed: "Completed", error: "Error", success: "Success", unknown: "Unknown", owner: "Owner", admin: "Admin", operator: "Operator", manager: "Manager", viewer: "Viewer", critical: "Critical", urgent: "Urgent", high: "High", medium: "Medium", low: "Low", public: "Public", private: "Private", open: "Open", closed: "Closed", standard: "Standard", fast: "Fast", thorough: "Thorough",
};

export function tEnum(value: string | number | null | undefined): string | number {
  if (typeof value === "number") return value;
  if (!value) return "";
  if (!i18n.resolvedLanguage?.startsWith("ru")) return value;
  // Only known system enums are localized; custom values remain user content.
  return systemEnumLabels[value] ? tUI(systemEnumLabels[value], /^(ceo|cto|cmo|cfo|security|engineer|designer|pm|qa|devops|researcher|general)$/.test(value) ? { context: "agentRole" } : {}) : value;
}

const systemMessageKeys = [
  "Task paused - waiting on {{owner}}",
  "Latest retry failure: `{{code}}`",
  "Recovery owner: {{owner}}",
  "Recovery task: {{task}}",
  "Latest run: {{run}}",
  "Previous run: {{run}}",
  "Paperclip detected a non-retryable failure on this issue's continuation run (`{{code}}`). Skipping automatic retries and moving it to `blocked` so it is visible for intervention.",
  "Workspace ready · {{workspace}}",
  "Using {{model}}",
  "Strategy: `{{value}}`",
  "Branch: `{{value}}`",
  "CWD: `{{value}}`",
  "Worktree: `{{value}}`",
  "Warning: {{value}}",
  "Service: {{value}}"
];

let systemTemplates: Array<{ key: string; pattern: RegExp; names: string[] }> | undefined;

/** Server-authored copy only. Keep saved events, user text, code and IDs canonical. */
export function tSystemUI(message: string): string {
  if (!i18n.resolvedLanguage?.startsWith("ru") || message.length > 32000) return message;
  const translate = (text: string): string => {
    const exact = tUI(text);
    if (exact !== text) return exact;
    systemTemplates ??= systemMessageKeys.map(key => {
      const names: string[] = [];
      const parts = key.split(/(\{\{[^{}]+\}\})/);
      const pattern = parts.map(part => {
        const placeholder = part.match(/^\{\{([^{}]+)\}\}$/);
        if (placeholder) { names.push(placeholder[1]); return "([\\s\\S]+?)"; }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }).join("");
      return { key, pattern: new RegExp(`^${pattern}$`), names };
    });
    for (const template of systemTemplates) {
      const match = template.pattern.exec(text);
      if (match) return tUI(template.key, Object.fromEntries(template.names.map((name, i) => [name, match[i + 1]])));
    }
    return text;
  };
  const full = translate(message);
  if (full !== message) return full;
  return message.split(/(\n+)/).map(line => {
    if (!line.trim()) return line;
    const [, prefix, content] = line.match(/^(\s*(?:(?:#{1,6}|[-*]|\d+\.)\s+)?)([\s\S]*)$/)!;
    const translated = translate(content);
    if (translated !== content) return prefix + translated;
    const label = content.match(/^([^:]+): (.*)$/);
    if (label && tUI(label[1]) !== label[1]) return prefix + tUI(label[1]) + ": " + translate(label[2]);
    return line;
  }).join("");
}
