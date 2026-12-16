import { ReactNode } from "react";

export interface MetricRowProps {
  label: string;
  value: ReactNode;
  variant?: "default" | "muted";
  icon?: ReactNode;
  className?: string;
}

export function MetricRow({
  label,
  value,
  variant = "default",
  icon,
  className = "",
}: MetricRowProps) {
  return (
    <div
      className={`flex items-center justify-between gap-2 border-b border-[var(--line)] py-3 ${className} ${
        variant === "muted" ? "opacity-60" : ""
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {icon && <span className="flex-shrink-0 text-[var(--muted)]">{icon}</span>}
        <span className="text-xs uppercase tracking-wider text-[var(--muted)]">
          {label}
        </span>
      </div>
      <div className="text-sm font-medium text-[var(--ink)] flex-shrink-0 tabular-nums">
        {value}
      </div>
    </div>
  );
}
