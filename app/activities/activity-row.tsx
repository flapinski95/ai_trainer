import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MetricValue } from "@/components/telemetry-metrics";
import type { Workout } from "@/backend/workouts/model";
import { activityDate, activityHref, activitySport, distanceNumber, duration } from "./presentation";

export function ActivityRow({ workout, heading: Heading = "h2" }: { workout: Workout; heading?: "h2" | "h3" }) {
  return <article className="grid min-w-0 gap-3 border-b border-[var(--line)] py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,17rem)] sm:items-center">
    <div className="min-w-0">
      <p className="flex flex-wrap gap-x-2 text-xs text-[var(--muted)]">
        <time dateTime={workout.startedAt}>{activityDate.format(new Date(workout.startedAt))}</time>
        <span>{activitySport(workout.sport)} · {workout.provider === "strava" ? "Strava" : "Garmin"}</span>
      </p>
      <Heading className="text-base font-semibold">
        <Link href={activityHref(workout)} className="inline-flex min-h-11 items-center gap-2 hover:text-[var(--accent-ink)]">
          <span className="min-w-0 [overflow-wrap:anywhere]">{workout.name}</span>
          <ArrowRight size={15} aria-hidden="true" className="shrink-0 text-[var(--accent-ink)]" />
        </Link>
      </Heading>
    </div>
    <dl className="grid grid-cols-2 gap-x-3 sm:gap-x-5">
      <div><dt className="text-xs text-[var(--muted)]">Dystans</dt><dd className="font-medium"><MetricValue value={distanceNumber.format(workout.distance / 1000)} unit="km" /></dd></div>
      <div><dt className="text-xs text-[var(--muted)]">Czas ruchu</dt><dd className="font-medium"><MetricValue value={duration(workout.movingTime)} /></dd></div>
    </dl>
  </article>;
}
