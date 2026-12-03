import { tUI } from "../i18n/ui-text";
export function DevModeIndicator({ backendDev }: { backendDev?: boolean }) {
  if (import.meta.env.MODE !== "development" || !backendDev) return null;

  return (
    <div
      role="status"
      title="Фронтенд и бэкенд запущены в режиме разработки"
      className="flex h-5 shrink-0 items-center justify-center bg-(--dev-indicator-background) text-(--dev-indicator-foreground) text-(length:--text-micro) font-semibold tracking-(--tracking-caps)"
    >{tUI("DEV")}</div>
  );
}
