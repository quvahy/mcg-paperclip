import { tUI } from "../../i18n/ui-text";
import type { CaseStatus as CaseStatusValue } from "@/api/cases";
import { StatusBadge } from "@/components/StatusBadge";

export const CASE_STATUS_LABELS: Record<CaseStatusValue, string> = {
  draft: tUI("Draft"),
  in_progress: tUI("In progress"),
  in_review: tUI("In review"),
  approved: tUI("Approved"),
  done: tUI("Done"),
  cancelled: tUI("Cancelled"),
};

export function CaseStatus({ status, className }: { status: CaseStatusValue; className?: string }) {
  return <StatusBadge status={status} label={CASE_STATUS_LABELS[status]} className={className} />;
}
