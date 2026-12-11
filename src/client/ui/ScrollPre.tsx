import type { ReactNode } from "react";

/** A <pre> that can scroll; keyboard users reach it with Tab so they can scroll with the arrow keys. */
export function ScrollPre({ className, children }: { className?: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard focusable
    <pre className={className} tabIndex={0}>
      {children}
    </pre>
  );
}
