import type { ReactNode } from "react";

interface BannerProps {
  tone?: "info" | "warning" | "danger";
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}

export function Banner({ tone = "info", title, children, actions }: BannerProps) {
  const role = tone === "info" ? "status" : "alert";
  return (
    <div className={`banner banner-${tone}`} role={role}>
      <div className="banner-body">
        <p className="banner-title">{title}</p>
        {children && <div className="banner-text">{children}</div>}
        {actions && <div className="banner-actions">{actions}</div>}
      </div>
    </div>
  );
}
