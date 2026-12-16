import { ReactNode } from "react";

export interface SectionProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  layout?: "default" | "grid" | "stack";
}

export function Section({
  title,
  subtitle,
  children,
  className = "",
  layout = "default",
}: SectionProps) {
  const layoutClass = {
    default: "space-y-4",
    grid: "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3",
    stack: "space-y-3",
  }[layout];

  return (
    <section className={className}>
      {title && (
        <div className="mb-5">
          <h2 className="font-['Newsreader',Georgia,serif] text-lg font-medium text-[var(--ink)]">
            {title}
          </h2>
          {subtitle && (
            <p className="text-sm text-[var(--muted)] mt-1">{subtitle}</p>
          )}
        </div>
      )}
      <div className={layoutClass}>{children}</div>
    </section>
  );
}
