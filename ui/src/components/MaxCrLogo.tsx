import type { SVGProps } from "react";

export function MaxCrLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 356 90" role="img" aria-label="MAX Clean Room" className={className} {...props}>
      <text x="0" y="76" textLength="216" lengthAdjust="spacingAndGlyphs" fontFamily="'Times New Roman', Georgia, serif" fontSize="88" fontWeight="700" className="fill-cyan-500 dark:fill-cyan-400">MAX</text>
      <g fill="currentColor" fontFamily="'Times New Roman', Georgia, serif" fontSize="40">
        <text x="225" y="40" textLength="129" lengthAdjust="spacingAndGlyphs">CLEAN</text>
        <text x="225" y="77" textLength="129" lengthAdjust="spacingAndGlyphs">ROOM</text>
      </g>
    </svg>
  );
}
