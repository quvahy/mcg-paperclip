import { tUI } from "../i18n/ui-text";
/**
 * Prosumer copy for the Apps surface (PAP-10856).
 *
 * The P1a gallery manifest carries developer-flavoured taglines and credential
 * labels (e.g. "Connect Zapier-hosted MCP actions", "Zapier MCP token"). Those
 * strings would fail the vocabulary gate from PAP-10827 — no "MCP", "server",
 * "profile", "policy", "gateway", or "transport" anywhere on this surface. So
 * the UI never renders the raw manifest copy directly: it looks up plain copy
 * here, and `sanitizeProsumerCopy` is a final backstop for any free-text we do
 * surface (app names, fallback taglines).
 */

/** Words that must never appear in prosumer-facing copy on the Apps surface. */
const BANNED_WORDS = [
  "mcp",
  "server",
  "profile",
  "policy",
  "gateway",
  "transport",
  "stdio",
  "endpoint",
];

const BANNED_RE = new RegExp(`\\b(${BANNED_WORDS.join("|")})s?\\b`, "gi");

/**
 * Strip banned vocabulary from a free-text string as a last-resort backstop.
 * Prefer curated copy below; this only protects against manifest text we can't
 * fully control (e.g. a newly added gallery app with no curated entry yet).
 */
export function sanitizeProsumerCopy(text: string): string {
  return text
    .replace(BANNED_RE, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,])/g, "$1")
    .trim();
}

export interface AppCopy {
  /** Two short lines for the gallery card (M2). */
  tagline: string;
  /** Single line for the connect step header (M3b). */
  short: string;
}

/**
 * Curated prosumer copy keyed by gallery key. Taken from the M-series wires
 * (https://happy-grove-jzyc.here.now/). Apps without an entry fall back to a
 * generic, gate-safe line.
 */
const APP_COPY: Record<string, AppCopy> = {
  zapier: {
    tagline: tUI("Reach 9,000+ apps your team already uses."),
    short: tUI("Reach 9,000+ apps from your agents."),
  },
  github: {
    tagline: tUI("Read code and pull requests, comment on issues."),
    short: tUI("Read code and pull requests, comment on issues."),
  },
  slack: {
    tagline: tUI("Send and read messages in your team's channels."),
    short: tUI("Send and read messages in your channels."),
  },
  notion: {
    tagline: tUI("Read and update pages in your workspace."),
    short: tUI("Read and update pages in your workspace."),
  },
  railway: {
    tagline: tUI("Inspect services, read logs, and manage deployments."),
    short: tUI("Connect Railway for deployments, logs, and container access."),
  },
  posthog: {
    tagline: tUI("Explore product usage, errors, flags, and experiments."),
    short: tUI("Sign in with PostHog. Project pinning and access controls are optional."),
  },
  ditto: {
    tagline: tUI("Reuse approved product copy and follow your style guide."),
    short: tUI("Sign in with Ditto. API keys are optional."),
  },
  gauge: {
    tagline: tUI("Track your brand in AI answers and run content workflows."),
    short: tUI("Sign in with Gauge and pick an organization. API keys are optional."),
  },
  neon: {
    tagline: tUI("Manage Postgres projects, branches, and queries."),
    short: tUI("Sign in with Neon. Project pinning and read-only mode are optional."),
  },
  superagent: {
    tagline: tUI("Review security findings and run red-team checks."),
    short: tUI("Connect with a Superagent API key. Billable and destructive tools stay under action policies."),
  },
  linear: {
    tagline: tUI("Create, update and read tickets."),
    short: tUI("Create, update and read tickets."),
  },
  "google-sheets": {
    tagline: tUI("Read and update selected spreadsheets."),
    short: tUI("Read spreadsheets or update the files you choose."),
  },
  gmail: {
    tagline: tUI("Read mail and create drafts for your review."),
    short: tUI("Read mail and create drafts for your review."),
  },
  "google-drive": {
    tagline: tUI("Find, read, and create files in Drive."),
    short: tUI("Find, read, and create files in Drive."),
  },
  "google-docs": {
    tagline: tUI("Read and update documents."),
    short: tUI("Read and update documents."),
  },
  "google-slides": {
    tagline: tUI("Read and update presentations."),
    short: tUI("Read and update presentations."),
  },
  "google-calendar": {
    tagline: tUI("Review calendars and manage events."),
    short: tUI("Review calendars and manage events."),
  },
  "google-chat": {
    tagline: tUI("Read conversations and send messages."),
    short: tUI("Read conversations and send messages."),
  },
  "google-people": {
    tagline: tUI("Look up contacts and people in your directory."),
    short: tUI("Look up contacts and people in your directory."),
  },
  "google-workspace-search": {
    tagline: tUI("Search across your Google workspace."),
    short: tUI("Search across your Google workspace."),
  },
  hubspot: {
    tagline: tUI("Look up contacts and update deal stages."),
    short: tUI("Look up contacts and update deal stages."),
  },
  intercom: {
    tagline: tUI("Read and reply to customer conversations."),
    short: tUI("Read and reply to customer conversations."),
  },
  figma: {
    tagline: tUI("Read files and post comments on frames."),
    short: tUI("Read files and post comments on frames."),
  },
  stripe: {
    tagline: tUI("Read customers, invoices, and payouts."),
    short: tUI("Read customers, invoices, and payouts."),
  },
  context7: {
    tagline: tUI("Look up up-to-date docs for your libraries."),
    short: tUI("Look up up-to-date docs for your libraries."),
  },
};

const GENERIC: AppCopy = {
  tagline: "Give your agents access to this app.",
  short: "Give your agents access to this app.",
};

/** Curated, gate-safe copy for a gallery app. */
export function appCopyFor(key: string, fallbackTagline?: string | null): AppCopy {
  const curated = APP_COPY[key];
  if (curated) return curated;
  if (fallbackTagline) {
    const cleaned = sanitizeProsumerCopy(fallbackTagline);
    if (cleaned) return { tagline: cleaned, short: cleaned };
  }
  return GENERIC;
}

/**
 * Label for a single credential field on the key-paste step (M3b). The raw
 * manifest label can contain banned vocab ("Zapier MCP token"), so for the
 * common single-field case we present "Your {App} key" per the wires; multi-
 * field apps fall back to a sanitized version of the manifest label.
 */
export function credentialFieldLabel(
  appName: string,
  rawLabel: string,
  fieldCount: number,
): string {
  if (fieldCount <= 1) return tUI("Your {{value0}} key", { value0: (appName) });
  const cleaned = sanitizeProsumerCopy(rawLabel);
  return cleaned || `Your ${appName} key`;
}
