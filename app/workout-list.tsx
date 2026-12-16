import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Workout } from "@/backend/workouts/model";
import { ActivityRow } from "./activities/activity-row";

export function WorkoutList({ connected, error, workouts }: { connected: boolean; error: boolean; workouts: Workout[] }) {
  return <section id="activities" aria-labelledby="recent-workouts" className="mt-10">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--line)] pb-2">
      <h2 id="recent-workouts" className="text-xl font-semibold">Ostatnie treningi</h2>
      <Link href="/activities" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--accent-ink)]">
        Wszystkie aktywności <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </div>
    {error ? <p className="notice" role="alert">Nie można odczytać treningów. Spróbuj odświeżyć dziennik.</p>
      : workouts.length ? <ul>{workouts.slice(0, 4).map((workout) =>
        <li key={`${workout.provider}-${workout.id}`}><ActivityRow workout={workout} heading="h3" /></li>,
      )}</ul>
      : <p className="py-5 text-[var(--muted)]">{connected ? "Twój dziennik jest jeszcze pusty." : "Połącz konto sportowe, aby zobaczyć treningi."}</p>}
  </section>;
}
