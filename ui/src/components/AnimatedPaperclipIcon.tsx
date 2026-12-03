import { tUI } from "../i18n/ui-text";
import type { SVGProps } from "react";
import { cn } from "../lib/utils";
import { MaxCrIcon } from "./MaxCrIcon";

export function AnimatedPaperclipIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <MaxCrIcon
      className={cn("maxcr-loading-icon", className)}
      {...props}
    />
  );
}

/** Retain the upstream exports so every existing loading surface uses our mark. */
export function PaperclipLoading({ className }: { className?: string }) {
  return (
    <div
      role="status"
      className={cn("flex min-h-dvh w-full items-center justify-center", className)}
    >
      <AnimatedPaperclipIcon className="h-24 w-24 text-cyan-600 dark:text-cyan-400" />
      <span className="sr-only">{tUI("Loading…")}</span>
    </div>
  );
}
