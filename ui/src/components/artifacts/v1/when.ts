import { tUI, uiLocale } from "../../../i18n/ui-text";
const DAY = 86_400_000;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** The Artifacts page's form: "4:05 PM" · "Yesterday" · "Monday" · "Sep 12". */
export function updatedLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY);
  if (days <= 0) return date.toLocaleTimeString(uiLocale(), { hour: "numeric", minute: "2-digit" });
  if (days === 1) return tUI("Yesterday");
  if (days < 7) return date.toLocaleDateString(uiLocale(), { weekday: "long" });
  return date.toLocaleDateString(uiLocale(), { month: "short", day: "numeric" });
}

/** The panel row's form: "Today" · "Yesterday" · "2D ago" · "July 23". */
export function panelDateLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY);
  if (days <= 0) return tUI("Today");
  if (days === 1) return tUI("Yesterday");
  if (days < 7) return tUI("{{value0}}D ago", { value0: (days) });
  return date.toLocaleDateString(uiLocale(), { month: "long", day: "numeric" });
}

export const countLabel = (count: number) => `${count} ${count === 1 ? "Artifact" : "Artifacts"}`;

export function sizeLabel(bytes: number | null | undefined): string | null {
  if (bytes == null) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return tUI("{{value0}} KB", { value0: ((bytes / 1024).toFixed(1)) });
  return tUI("{{value0}} MB", { value0: ((bytes / (1024 * 1024)).toFixed(1)) });
}
