import { tUI } from "../i18n/ui-text";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { brandChipBadge, type BrandChipColor } from "@/lib/status-colors";

/**
 * The load-bearing visual grammar for the built-in bundle status panel
 * (Reflection Coach — [PAP-13099], ux-spec §4). Each variant double-encodes
 * state as glyph + word + color so it never relies on color alone
 * (WCAG 1.4.1). Colors route through the shared `brandChipBadge` families — no
 * bespoke tints are minted here (ux-spec §10).
 *
 * A single resource shows at most one readiness chip and at most one drift
 * chip; when both a readiness problem and a drift state coexist, the caller
 * suppresses the drift chip until readiness is `ready` (ux-spec §4).
 */
export type ResourceStatusVariant =
  | "ready"
  | "needs_setup"
  | "missing"
  | "error"
  | "update_available"
  | "drifted"
  | "schedule_off"
  | "schedule_on"
  | "pending_approval"
  | "proposal_pending";

interface VariantSpec {
  color: BrandChipColor;
  glyph: string;
  label: string;
  title: string;
}

const VARIANTS: Record<ResourceStatusVariant, VariantSpec> = {
  ready: { color: "green", glyph: "●", label: tUI("Ready"), title: tUI("Materialized and matches the shipped default") },
  needs_setup: { color: "amber", glyph: "⚠", label: tUI("Needs setup"), title: tUI("Present but not usable yet") },
  missing: { color: "amber", glyph: "⚠", label: tUI("Missing"), title: "Expected resource absent; reconcile will recreate it" },
  error: { color: "red", glyph: "✕", label: tUI("Error"), title: tUI("Failed to load or reconcile") },
  update_available: {
    color: "blue",
    glyph: "↑",
    label: tUI("Update available"),
    title: tUI("Unedited — a newer shipped default can be applied"),
  },
  drifted: {
    color: "gray",
    glyph: "✎",
    label: tUI("Drifted"),
    title: "You've edited this; your changes are kept, not overwritten",
  },
  schedule_off: {
    color: "gray",
    glyph: "◌",
    label: tUI("Schedule off"),
    title: tUI("No background work runs until you enable it — costs zero tokens"),
  },
  schedule_on: { color: "green", glyph: "●", label: tUI("Weekly"), title: tUI("Runs on the weekly schedule") },
  pending_approval: {
    color: "amber",
    glyph: "⚠",
    label: tUI("Pending approval"),
    title: tUI("Waiting on board hire approval before it can run"),
  },
  proposal_pending: {
    color: "blue",
    glyph: "↑",
    label: tUI("Proposal pending"),
    title: tUI("A proposed update is waiting for your review"),
  },
};

export function ResourceStatusChip({
  variant,
  label,
  compact = false,
  className,
}: {
  variant: ResourceStatusVariant;
  /** Override the default label (e.g. "Weekly · Mon 09:00 UTC"). */
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const spec = VARIANTS[variant];
  return (
    <Badge
      variant="outline"
      className={cn(
        brandChipBadge[spec.color],
        "font-medium",
        compact && "px-1.5 py-0 text-(length:--text-nano)",
        className,
      )}
      title={spec.title}
    >
      <span aria-hidden="true">{spec.glyph}</span>
      {label ?? spec.label}
    </Badge>
  );
}
