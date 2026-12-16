import { auth } from "@/auth";
import { authSettings } from "@/lib/server-config";
import { recentWorkouts, workoutProvider } from "@/lib/workouts";
import type { Workout } from "@/backend/workouts/store";
import { MetricGrid, MetricValue, type TelemetryMetric } from "@/components/telemetry-metrics";
import { DashboardPullRefresh } from "./dashboard-pull-refresh";
import { RecoverySummary } from "./recovery-summary";
import { WorkoutList } from "./workout-list";

export const dynamic = "force-dynamic";
const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "Europe/Warsaw",
  year: "numeric",
});
const metricNumber = new Intl.NumberFormat("pl-PL", {
  maximumFractionDigits: 1,
});
const weekdayFormatter = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw",
  weekday: "short",
});

function dateKey(date: Date) {
  const parts = dateKeyFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "00";
  const day = parts.find((part) => part.type === "day")?.value ?? "00";
  return `${year}-${month}-${day}`;
}

function shiftDateKey(key: string, days: number) {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function workoutTime(workout: Workout) {
  return workout.provider === "garmin" ? workout.elapsedTime : workout.movingTime;
}

function isRunningWorkout(workout: Workout) {
  return /run|trail|hike/i.test(workout.sport);
}

function isCyclingWorkout(workout: Workout) {
  return /ride|gravel|cycl|bike/i.test(workout.sport);
}

function formatPace(secondsPerKilometer: number | null) {
  if (secondsPerKilometer === null || !Number.isFinite(secondsPerKilometer)) return null;
  const totalSeconds = Math.round(secondsPerKilometer);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function summarizeWorkouts(workouts: Workout[]) {
  const runningWorkouts = workouts.filter(isRunningWorkout);
  const cyclingWorkouts = workouts.filter(isCyclingWorkout);
  const average = (activities: Workout[], key: "averageHeartRate" | "averagePower") => {
    const values = activities
      .map((workout) => workout[key])
      .filter((value): value is number => value !== undefined && Number.isFinite(value));
    return values.length
      ? Math.round(values.reduce((total, value) => total + value, 0) / values.length)
      : null;
  };
  const runningDistance = runningWorkouts.reduce((total, workout) => total + workout.distance, 0);
  const runningMovingTime = runningWorkouts.reduce((total, workout) => total + workout.movingTime, 0);

  return {
    count: workouts.length,
    distance: workouts.reduce((total, workout) => total + workout.distance, 0),
    duration: workouts.reduce((total, workout) => total + workoutTime(workout), 0),
    elevation: workouts.reduce((total, workout) => total + (workout.elevationGain ?? 0), 0),
    averageHeartRate: average(workouts, "averageHeartRate"),
    averagePower: average(cyclingWorkouts, "averagePower"),
    averagePace: runningDistance > 0 && runningMovingTime > 0
      ? formatPace(runningMovingTime / (runningDistance / 1000))
      : null,
  };
}

export default async function Home({ searchParams }: {
  searchParams: Promise<{ import?: string }>;
}) {
  const query = await searchParams;
  const settings = authSettings();
  const configured = Boolean(settings);
  const session = configured ? await auth() : null;
  let connectionError = false;
  let selectedProvider: "strava" | "garmin" | null = null;
  try {
    selectedProvider = await workoutProvider();
  } catch {
    connectionError = true;
  }
  const connected = selectedProvider !== null;
  let workouts: Workout[] = [];
  let workoutsError = false;
  if (connected) {
    try {
      workouts = await recentWorkouts();
    } catch {
      workoutsError = true;
    }
  }
  const todayKey = dateKey(new Date());
  const weekStartKey = shiftDateKey(todayKey, -6);
  const monthStartKey = `${todayKey.slice(0, 7)}-01`;
  const workoutsByDate = workouts.map((workout) => ({
    workout,
    date: dateKey(new Date(workout.startedAt)),
  }));
  const workoutsThisWeek = workoutsByDate
    .filter(({ date }) => date >= weekStartKey && date <= todayKey)
    .map(({ workout }) => workout);
  const weeklySummary = summarizeWorkouts(workoutsThisWeek);
  const dailyLoads = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDateKey(weekStartKey, index);
    const distance = workoutsThisWeek
      .filter((workout) => dateKey(new Date(workout.startedAt)) === date)
      .reduce((total, workout) => total + workout.distance, 0) / 1000;
    return {
      date,
      label: weekdayFormatter.format(new Date(`${date}T12:00:00Z`)).replace(".", ""),
      distance,
    };
  });
  const maxDailyDistance = Math.max(0, ...dailyLoads.map(({ distance }) => distance));
  const periods = [
    {
      label: "Tydzień",
      summary: weeklySummary,
    },
    {
      label: "Miesiąc",
      summary: summarizeWorkouts(
        workoutsByDate
          .filter(({ date }) => date >= monthStartKey && date <= todayKey)
          .map(({ workout }) => workout),
      ),
    },
  ];
  return (
    <DashboardPullRefresh>
      <header className="mb-6 pt-6 sm:pt-10">
        <p className="mb-2 text-xs tracking-wider text-[var(--muted)] uppercase">AI Trainer · Dziennik sportowy</p>
        <h1 className="text-4xl sm:text-6xl">Dziennik treningowy</h1>
      </header>
          {connectionError && (
            <p className="notice" role="alert">
              Nie można odczytać statusu połączeń.
            </p>
          )}
          {query.import === "garmin" && (
            <p className="notice notice-success" role="status">
              Historia Garmina została zaimportowana.
              {selectedProvider === "strava" && " Dziennik pokazuje Stravę jako główne źródło; historia Garmina pozostaje zapisana osobno."}
            </p>
          )}
          <RecoverySummary
            key={session?.user.id}
            userId={session?.user.id}
          />
          <section className="mt-8" aria-labelledby="volume-heading">
            <h2 id="volume-heading" className="mb-4 text-xl font-semibold">Objętość treningowa</h2>
            {!connected || workoutsError ? <p className="text-[var(--muted)]">{workoutsError || connectionError ? "Dane treningowe są chwilowo niedostępne." : "Połącz źródło treningów, aby zobaczyć podsumowanie."}</p> :
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <figure className="min-w-0 border-t border-[var(--line)] pt-3">
                  <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-semibold">
                    Kilometraż · ostatnie 7 dni <MetricValue value={metricNumber.format(weeklySummary.distance / 1000)} unit="km" />
                  </figcaption>
                  <ol className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2">
                    {dailyLoads.map(({ date, label, distance }) => <li key={date} className="grid min-w-0 grid-rows-[auto_4.5rem_auto] gap-1 text-xs tabular-nums">
                      <span className="sr-only">{metricNumber.format(distance)} km</span>
                      <span aria-hidden="true" className="text-[var(--muted)] [overflow-wrap:anywhere]">{metricNumber.format(distance)}</span>
                      <span aria-hidden="true" className="flex items-end border-b border-[var(--line)]"><span className="block w-full bg-[var(--accent)]" style={{ height: `${maxDailyDistance > 0 ? distance / maxDailyDistance * 100 : 0}%`, opacity: date === todayKey ? 1 : 0.65 }} /></span>
                      <time dateTime={date} className="text-[var(--muted)]">{label}</time>
                    </li>)}
                  </ol>
                </figure>
                <div className="grid min-w-0 gap-5 sm:grid-cols-2">
                  {periods.map(({ label, summary }) => {
                    const metrics: TelemetryMetric[] = [
                      { label: "Dystans", value: metricNumber.format(summary.distance / 1000), unit: "km" },
                      { label: "Czas", value: `${Math.floor(summary.duration / 3600)}:${String(Math.floor(summary.duration / 60) % 60).padStart(2, "0")}`, unit: "h:mm" },
                      { label: "Treningi", value: summary.count },
                      { label: "Przewyższenie", value: Math.round(summary.elevation), unit: "m" },
                    ];
                    if (summary.averageHeartRate !== null) metrics.push({ label: "Śr. tętno", value: summary.averageHeartRate, unit: "bpm" });
                    if (summary.averagePace !== null) metrics.push({ label: "Śr. tempo", value: summary.averagePace, unit: "min/km" });
                    if (summary.averagePower !== null) metrics.push({ label: "Śr. moc", value: summary.averagePower, unit: "W" });
                    return <div key={label} className="min-w-0 border-t border-[var(--line)] pt-3">
                      <h3 className="font-semibold">{label}</h3><MetricGrid metrics={metrics} columns="two" />
                    </div>;
                  })}
                </div>
              </div>}
          </section>
          <WorkoutList
            connected={connected}
            error={workoutsError}
            workouts={workouts}
          />
    </DashboardPullRefresh>
  );
}
