import type { ReactNode } from "react";

interface StateMessageProps {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  /** Use "alert" for errors so assistive tech announces them. */
  role?: "alert" | "status";
}

/** Designed empty, error and loading-failure states: say what happened, offer the next step. */
export function StateMessage({ title, children, actions, role }: StateMessageProps) {
  return (
    <div className="state" role={role}>
      <p className="state-title">{title}</p>
      {children && <div>{children}</div>}
      {actions && <div className="banner-actions">{actions}</div>}
    </div>
  );
}

export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="skeleton-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
        <div key={i} className="skeleton-row">
          <span className="skeleton" style={{ width: `${40 + ((i * 17) % 45)}%` }} />
          <span className="skeleton" style={{ width: "28%" }} />
        </div>
      ))}
    </div>
  );
}
