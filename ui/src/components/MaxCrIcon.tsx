import type { SVGProps } from "react";

/** Shared MAX Clean Room monogram; also used by the app's favicon assets. */
export function MaxCrIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden={props["aria-label"] ? undefined : true} {...props}>
      <path d="M4 20V4h4l4 9 4-9h4v16h-4V11l-4 8-4-8v9Z" />
    </svg>
  );
}
