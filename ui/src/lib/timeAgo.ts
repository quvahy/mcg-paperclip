import { tUI } from "../i18n/ui-text";
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;

export function timeAgo(date: Date | string): string {
  const now = Date.now();
  const then = new Date(date).getTime();
  const seconds = Math.round((now - then) / 1000);

  if (seconds < MINUTE) return tUI("just now");
  if (seconds < HOUR) {
    const m = Math.floor(seconds / MINUTE);
    return tUI("{{count}}m ago", { count: m });
  }
  if (seconds < DAY) {
    const h = Math.floor(seconds / HOUR);
    return tUI("{{count}}h ago", { count: h });
  }
  if (seconds < WEEK) {
    const d = Math.floor(seconds / DAY);
    return tUI("{{count}}d ago", { count: d });
  }
  if (seconds < MONTH) {
    const w = Math.floor(seconds / WEEK);
    return tUI("{{count}}w ago", { count: w });
  }
  const mo = Math.floor(seconds / MONTH);
  return tUI("{{count}}mo ago", { count: mo });
}
