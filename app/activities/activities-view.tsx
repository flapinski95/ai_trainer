"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import useSWR, { SWRConfig } from "swr";
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import type { ActivitiesPage, ActivityType } from "@/backend/workouts/activities";
import { Button } from "@/components/button";
import { Skeleton } from "@/components/loading-skeleton";
import { ActivityRow } from "./activity-row";

const filters: { value: ActivityType; label: string }[] = [
  { value: "all", label: "Wszystkie" },
  { value: "cycling", label: "Kolarstwo" },
  { value: "running", label: "Bieg" },
];

class ActivitiesError extends Error {
  constructor(public readonly status: number) {
    super(status === 401 ? "Sesja wygasła. Zaloguj się ponownie w profilu."
      : status === 400 ? "Ta strona jest już nieaktualna. Wróć do początku listy."
        : "Nie można pobrać treningów. Spróbuj ponownie.");
  }
}

async function fetchActivities(url: string): Promise<ActivitiesPage> {
  const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new ActivitiesError(response.status);
  return response.json();
}

function ActivitiesSkeleton() {
  return <div role="status" aria-label="Ładowanie aktywności">
    {[0, 1, 2, 3].map((item) => <div key={item} className="grid gap-4 border-b border-[var(--line)] py-4 sm:grid-cols-[1fr_17rem]">
      <div className="space-y-3"><Skeleton width="w-1/3" height="h-3" /><Skeleton width="w-2/3" height="h-5" /></div>
      <div className="grid grid-cols-2 gap-4"><Skeleton count={2} height="h-8" /></div>
    </div>)}
  </div>;
}

function ActivitiesList() {
  const [type, setType] = useState<ActivityType>("all");
  const [limit, setLimit] = useState(20);
  const [cursors, setCursors] = useState([""]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const page = cursors.length;
  const cursor = cursors[page - 1] ?? "";
  const params = new URLSearchParams({ page: String(page), limit: String(limit), type });
  if (cursor) params.set("cursor", cursor);
  const { data, error, isLoading, isValidating, mutate } = useSWR<ActivitiesPage, ActivitiesError>(
    `/api/activities?${params}`, fetchActivities,
    { revalidateOnFocus: false, dedupingInterval: 30000, shouldRetryOnError: false },
  );

  function movePage(nextCursor?: string) {
    setCursors((previous) => nextCursor ? [...previous, nextCursor] : previous.slice(0, -1));
    headingRef.current?.scrollIntoView({ block: "start" });
    headingRef.current?.focus({ preventScroll: true });
  }

  return <section className="mx-auto w-full max-w-5xl pb-8">
    <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-[var(--muted)] hover:text-[var(--accent-ink)]"><ArrowLeft size={16} aria-hidden="true" /> Dziennik</Link>
    <header className="my-4 flex flex-wrap items-center justify-between gap-3 border-y border-[var(--line)] py-5">
      <div>
        <p className="mb-1 text-xs tracking-wider text-[var(--muted)] uppercase">Archiwum treningowe</p>
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl sm:text-5xl">Aktywności</h1>
      </div>
      <Button variant="secondary" className="min-h-11" aria-label="Odśwież aktywności" type="button" disabled={isValidating} onClick={() => void mutate()}>
        <RefreshCw size={16} className={isValidating ? "motion-safe:animate-spin" : undefined} aria-hidden="true" />
      </Button>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
      <div role="group" aria-label="Dyscyplina" className="flex flex-wrap gap-x-3 sm:gap-x-5">
        {filters.map((filter) => <button key={filter.value} type="button" aria-pressed={type === filter.value}
          onClick={() => { setType(filter.value); setCursors([""]); }}
          className="min-h-11 border-b-2 border-transparent px-1 text-sm font-medium text-[var(--muted)] aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent-ink)]">{filter.label}</button>)}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-xs text-[var(--muted)]">Na stronie
        <select value={limit} onChange={(event) => { setLimit(Number(event.target.value)); setCursors([""]); }}
          className="min-h-11 border border-[var(--line)] bg-[var(--surface)] px-3 text-[var(--ink)]">
          {[10, 20, 50].map((size) => <option value={size} key={size}>{size}</option>)}
        </select>
      </label>
    </div>
    <div aria-busy={isLoading}>
      {isLoading ? <ActivitiesSkeleton /> : error ? <div role="alert" className="border-b border-[var(--line)] py-6">
        <p className="mb-3 text-[var(--muted)]">{error instanceof ActivitiesError ? error.message : "Nie można pobrać treningów."}</p>
        {error.status === 401 ? <Link href="/settings" className="inline-flex min-h-11 items-center underline underline-offset-4">Przejdź do profilu</Link>
          : <Button variant="secondary" className="min-h-11" type="button" onClick={() => { if (error.status === 400) setCursors([""]); else void mutate(); }}>{error.status === 400 ? "Pierwsza strona" : "Spróbuj ponownie"}</Button>}
      </div> : data?.activities.length ? <ul aria-label="Lista aktywności">
        {data.activities.map((workout) => <li key={`${workout.provider}-${workout.id}`}><ActivityRow workout={workout} /></li>)}
      </ul> : <div className="border-b border-[var(--line)] py-6">
        <h2 className="text-lg font-medium">{data?.nextCursor ? "Brak wyników na tej stronie" : type === "all" ? "Brak treningów" : "Brak treningów w tej dyscyplinie"}</h2>
        {data?.nextCursor ? <p className="mt-2 text-[var(--muted)]">Sprawdź następną stronę wyników.</p>
          : <Link href="/settings" className="inline-flex min-h-11 items-center text-sm text-[var(--accent-ink)] underline underline-offset-4">Połączenia i import</Link>}
      </div>}
    </div>
    <nav aria-label="Strony aktywności" className="mt-5 flex flex-wrap items-center justify-between gap-2">
      <Button variant="secondary" className="min-h-11" type="button" disabled={page === 1 || isLoading} onClick={() => movePage()}><ChevronLeft size={16} aria-hidden="true" /> Poprzednia</Button>
      <span role="status" className="text-xs tabular-nums text-[var(--muted)]">Strona {page}</span>
      <Button variant="secondary" className="min-h-11" type="button" disabled={isLoading || Boolean(error) || !data?.nextCursor}
        onClick={() => { if (data?.nextCursor) movePage(data.nextCursor); }}>Następna <ChevronRight size={16} aria-hidden="true" /></Button>
    </nav>
  </section>;
}

export function ActivitiesView() {
  return <SWRConfig value={{ provider: () => new Map() }}><ActivitiesList /></SWRConfig>;
}
