"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import useSWR from "swr";
import { Skeleton } from "@/components/loading-skeleton";
import { MetricGrid, MetricValue } from "@/components/telemetry-metrics";
import type { DailyValues } from "@/backend/garmin/daily-metrics";
import { recoverySignals, type recoveryBaseline } from "@/backend/garmin/readiness";
import { coachEntry } from "./chat/entry-prompts";

type DailyMetric = {
  date?: string | null;
  values?: DailyValues;
};

export function RecoverySummary({ userId }: { userId?: string }) {
  const enabled = Boolean(userId);
  const [metric, setMetric] = useState<DailyMetric | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  const comparison = useSWR<{ baseline?: ReturnType<typeof recoveryBaseline> }>(userId && metric?.date && (metric.values?.hrvLastNightAverage || metric.values?.restingHeartRate)
    ? [`/api/health/daily?date=${encodeURIComponent(metric.date)}&comparison=1`, userId] as const : null, async ([url]: readonly [string, string]) => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("recovery_comparison_unavailable");
    return response.json();
  }, { revalidateOnFocus: false, dedupingInterval: 300_000, errorRetryCount: 1, refreshInterval: 300_000 });

  useEffect(() => {
    if (!enabled) {
      setMetric(null);
      return;
    }

    let active = true;
    let pending = false;
    let retryOnResume = false;
    let controller: AbortController | undefined;
    let interval: number | undefined;

    function stopPolling() {
      if (interval === undefined) return;
      window.clearInterval(interval);
      interval = undefined;
    }

    function startPolling() {
      if (interval !== undefined) return;
      interval = window.setInterval(() => void refresh(), 5000);
    }

    async function refresh() {
      if (!active || pending || document.visibilityState === "hidden") return;
      pending = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 10000);
      try {
        let response: Response | undefined;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          response = await fetch("/api/health/daily", {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          });
          if (response.status !== 401 || attempt === 2) break;
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 400 * (attempt + 1));
          });
        }
        if (!response || !response.ok) {
          if (active) setFailed(true);
          retryOnResume = true;
          stopPolling();
          return;
        }
        const dailyMetric = await response.json() as DailyMetric;
        if (active) {
          setMetric(dailyMetric);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
        retryOnResume = true;
        stopPolling();
      } finally {
        if (active) setLoading(false);
        window.clearTimeout(timeout);
        pending = false;
      }
    }
    void refresh();
    startPolling();
    const resume = () => {
      if (!active || document.visibilityState === "hidden") return;
      if (retryOnResume) {
        retryOnResume = false;
        startPolling();
      }
      void refresh();
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);

    return () => {
      active = false;
      controller?.abort();
      stopPolling();
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [enabled]);

  const values = enabled ? metric?.values : undefined;
  const duration = values?.sleepDurationSeconds;
  const items = [
    { label: "Body Battery", value: values?.bodyBattery, unit: "/ 100" },
    { label: "HRV ostatniej nocy", value: values?.hrvLastNightAverage, unit: "ms" },
    { label: "Czas snu", value: duration === undefined ? undefined : `${Math.floor(duration / 3600)}:${String(Math.floor(duration / 60) % 60).padStart(2, "0")}`, unit: "h:mm" },
    { label: "Ocena snu", value: values?.sleepScore, unit: "/ 100" },
    { label: "Tętno spoczynkowe", value: values?.restingHeartRate, unit: "bpm" },
  ];
  const featured = items.find((item) => item.value !== undefined);
  const flags = values ? recoverySignals(values, comparison.data?.baseline) : undefined;
  const signals = [
    flags?.lowBattery && "Body Battery poniżej 55",
    flags?.lowHrv && "HRV co najmniej 10% poniżej bazy",
    flags?.highRhr && "Tętno spoczynkowe co najmniej 5 bpm powyżej bazy",
  ].filter((signal): signal is string => typeof signal === "string");
  return (
    <section id="recovery" aria-labelledby="recovery-heading" className="border-y border-[var(--line)] py-5 sm:py-7">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="recovery-heading" className="text-xl font-semibold">Poranny briefing</h2>
        <p className="text-xs tracking-wider text-[var(--muted)]">Garmin{enabled && metric?.date && <> · <time dateTime={metric.date}>{metric.date}</time></>}</p>
      </div>
      {enabled && loading ? <div role="status" aria-label="Ładowanie regeneracji" className="mt-5 grid gap-5 sm:grid-cols-[1fr_2fr]">
        <Skeleton width="w-28" height="h-16" /><div className="grid grid-cols-2 gap-4"><Skeleton count={4} height="h-10" /></div>
      </div> : featured ? <div className="mt-5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-8">
        <dl className="min-w-0 border-l border-[var(--line)] pl-4">
          <dt className="text-xs font-medium tracking-wider text-[var(--muted)] uppercase">{featured.label}</dt>
          <dd className="mt-1 text-5xl leading-none font-semibold sm:text-6xl"><MetricValue value={featured.value} unit={featured.unit} /></dd>
        </dl>
        <div><MetricGrid metrics={items.filter((item) => item !== featured).map((item) => ({
          ...item, value: item.value ?? <span className="text-xs font-normal text-[var(--muted)]">Brak pomiaru</span>, unit: item.value === undefined ? undefined : item.unit,
        }))} /></div>
      </div> : !failed || !enabled ? <p className="mt-4 text-[var(--muted)]">Brak pomiarów regeneracji. <Link className="underline underline-offset-4" href="/settings">{enabled ? "Sprawdź połączenie z Garminem" : "Zaloguj się i połącz Garmina"}</Link>.</p> : null}
      {enabled && failed && <p className="mt-4 text-sm text-[var(--muted)]" role="status">{featured ? "Nie udało się odświeżyć pomiarów. Pokazujemy ostatni odczyt." : "Nie udało się odczytać pomiarów z Garmina."}</p>}
      {featured && comparison.error && <p className="mt-4 text-xs text-[var(--muted)]" role="status">Porównanie z bazą jest chwilowo niedostępne.</p>}
      {signals.length > 0 && <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[var(--line)] pt-3">
        <ul className="border-l-2 border-[var(--accent)] pl-3 text-sm text-[var(--accent-ink)]">{signals.map((signal) => <li key={signal}>{signal}</li>)}</ul>
        <Link href={coachEntry("recovery", undefined, undefined, metric?.date ?? undefined)} className="inline-flex min-h-11 items-center gap-2 font-semibold text-[var(--accent-ink)]">Analizuj z trenerem <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>}
    </section>
  );
}