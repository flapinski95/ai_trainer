import { ReactNode } from "react";

export interface DataCardProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  layout?: "default" | "compact";
}

export function DataCard({
  title,
  subtitle,
  children,
  className = "",
  layout = "default",
}: DataCardProps) {
  const paddingClass = layout === "compact" ? "px-4 py-3" : "px-5 py-4";

  return (
    <article
      className={`rounded-sm border border-[var(--line)] bg-[var(--surface)] ${paddingClass} ${className}`}
    >
      {title && (
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-[var(--ink)]">{title}</h3>
          {subtitle && (
            <p className="text-xs text-[var(--muted)] mt-1">{subtitle}</p>
          )}
        </div>
      )}
      {children}
    </article>
  );
}
