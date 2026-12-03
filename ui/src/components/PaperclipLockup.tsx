import type { SVGProps } from "react";
import { MaxCrLogo } from "./MaxCrLogo";

interface PaperclipLockupProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  decorative?: boolean;
  title?: string;
}

/** Keep the upstream entry point while sharing the MAX Clean Room artwork. */
export function PaperclipLockup({ decorative = false, title = "MAX Clean Room", ...props }: PaperclipLockupProps) {
  return <MaxCrLogo {...props} role={decorative ? undefined : "img"} aria-hidden={decorative ? true : undefined} aria-label={decorative ? undefined : title} />;
}
