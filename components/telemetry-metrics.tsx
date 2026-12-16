import type { ReactNode } from "react";

export type TelemetryMetric = { label: string; value: ReactNode; unit?: string };

export function MetricValue({ value, unit }: Pick<TelemetryMetric, "value" | "unit">) {
  return <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums">
    <span>{value}</span>
    {unit && <span className="text-xs font-medium tracking-wider text-[var(--muted)]">{unit}</span>}
  </span>;
}

export function MetricGrid({ metrics, columns = "responsive" }: { metrics: TelemetryMetric[]; columns?: "two" | "responsive" }) {
  return <dl className={`grid grid-cols-2 gap-x-4 ${columns === "responsive" ? "sm:grid-cols-3 sm:gap-x-7" : ""}`}>
    {metrics.map(({ label, value, unit }) => <div key={label} className="min-w-0 border-b border-[var(--line)] py-3">
      <dt className="text-xs tracking-wide text-[var(--muted)]">{label}</dt>
      <dd className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]"><MetricValue value={value} unit={unit} /></dd>
    </div>)}
  </dl>;
}
