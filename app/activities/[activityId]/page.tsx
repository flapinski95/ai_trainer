import { GetItemCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { unmarshall } from "@aws-sdk/util-dynamodb";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { auth } from "@/auth";
import { authSettings } from "@/lib/server-config";
import { workoutProvider } from "@/lib/workouts";
import { loadActivityTelemetry } from "@/backend/ai/activity-details";
import { activityDiscipline } from "@/backend/workouts/activities";
import { workoutSchema } from "@/backend/workouts/model";
import { Skeleton } from "@/components/loading-skeleton";
import { MetricGrid, type TelemetryMetric } from "@/components/telemetry-metrics";
import { coachEntry } from "../../chat/entry-prompts";
import { activityDate, activitySport, distanceNumber, duration, pace } from "../presentation";
import { ActivityCharts } from "./charts";

export const dynamic = "force-dynamic";
type Summary = z.infer<typeof workoutSchema>;

function numeric(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

async function Report({ workout, raw }: { workout: Summary; raw: Record<string, unknown> }) {
  const loaded = await loadActivityTelemetry(workout.PK.slice("USER#".length), workout.activityId, {
    signal: AbortSignal.timeout(12000), requireDetail: false, requirePersistence: false, includeAltitude: true, provider: workout.provider,
  }).catch((error: unknown) => {
    console.warn("activity_report_telemetry_failed", { type: error instanceof Error ? error.name : "UnknownError" });
    return null;
  });
  const telemetry = loaded?.status === "ok" ? loaded.telemetry : null;
  const detail = workoutSchema.safeParse(telemetry?.data);
  const data = detail.success ? detail.data : workout;
  const running = activityDiscipline(data.sport_type) === "running";
  const speed = numeric(telemetry?.data.average_speed) ?? numeric(raw.average_speed)
    ?? (data.moving_time > 0 && data.distance > 0 ? data.distance / data.moving_time : undefined);
  const cadence = numeric(telemetry?.data.average_cadence) ?? numeric(raw.average_cadence);
  const metrics: TelemetryMetric[] = [
    { label: "Dystans", value: distanceNumber.format(data.distance / 1000), unit: "km" },
    { label: "Czas ruchu", value: duration(data.moving_time) },
  ];
  if (speed !== undefined && speed > 0) metrics.push(running
    ? { label: "Śr. tempo", value: pace(1000 / speed), unit: "min/km" }
    : { label: "Śr. prędkość", value: distanceNumber.format(speed * 3.6), unit: "km/h" });
  if (data.average_heartrate !== undefined) metrics.push({ label: "Śr. tętno", value: Math.round(data.average_heartrate), unit: "bpm" });
  if (data.total_elevation_gain !== undefined) metrics.push({ label: "Przewyższenie", value: Math.round(data.total_elevation_gain), unit: "m" });
  if (cadence !== undefined) metrics.push({ label: "Śr. kadencja", value: Math.round(cadence * (running && data.provider === "strava" ? 2 : 1)), unit: running ? "kroki/min" : "obr./min" });
  if (data.average_watts !== undefined) metrics.push({ label: "Śr. moc", value: Math.round(data.average_watts), unit: "W" });

  return <>
    <MetricGrid metrics={metrics} />
    {!telemetry && <p role="status" className="mt-4 text-sm text-[var(--muted)]">Nie udało się wczytać przebiegu wysiłku. Poniżej pokazujemy dostępne zapisane dane.</p>}
    <ActivityCharts streams={telemetry?.streams ?? {}} running={running} heartRateZones={data.heart_rate_zones} powerZones={data.power_zones} />
  </>;
}

const backClass = "inline-flex min-h-11 items-center gap-2 text-sm text-[var(--muted)] hover:text-[var(--accent-ink)]";

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ activityId: string }>; searchParams: Promise<{ provider?: string }> }) {
  const [{ activityId }, query] = await Promise.all([params, searchParams]);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(activityId)) notFound();
  const settings = authSettings();
  const session = settings ? await auth() : null;
  if (!settings || !session?.user.id) return <div className="screen-content"><div className="content">
    <Link href="/activities" className={backClass}><ArrowLeft size={16} aria-hidden="true" /> Aktywności</Link>
    <h1>Raport treningu</h1><p className="mt-3 text-[var(--muted)]">Zaloguj się w <Link className="underline" href="/settings">profilu</Link>, aby zobaczyć trening.</p>
  </div></div>;

  const result = await (async () => {
    const provider = query.provider === "strava" || query.provider === "garmin" ? query.provider : await workoutProvider();
    if (!provider) return { status: "missing" } as const;
    const client = new DynamoDBClient({ region: settings.AWS_REGION, maxAttempts: 2, requestHandler: { connectionTimeout: 1000, requestTimeout: 3000 } });
    const PK = `USER#${session.user.id}`;
    const SK = `ACTIVITY#${provider.toUpperCase()}#${activityId}`;
    const { Item } = await client.send(new GetItemCommand({
      TableName: settings.DYNAMODB_TABLE_NAME, ConsistentRead: true, Key: { PK: { S: PK }, SK: { S: SK } },
    }));
    if (!Item || Item.status?.S !== "ACTIVE" || Item.entityType?.S !== "WORKOUT") return { status: "missing" } as const;
    const raw = unmarshall(Item);
    const parsed = workoutSchema.parse(raw);
    if (parsed.PK !== PK || parsed.SK !== SK || parsed.provider !== provider || parsed.activityId !== activityId) throw new Error("activity_report_identity_mismatch");
    return { status: "ok", workout: parsed, raw } as const;
  })().catch((error: unknown) => {
    console.warn("activity_report_summary_failed", { type: error instanceof Error ? error.name : "UnknownError" });
    return { status: "unavailable" } as const;
  });

  if (result.status === "missing") notFound();
  if (result.status === "unavailable") return <div className="screen-content"><div className="content">
    <Link href="/activities" className={backClass}><ArrowLeft size={16} aria-hidden="true" /> Aktywności</Link>
    <h1>Raport treningu</h1><p className="notice mt-4" role="alert">Nie można odczytać treningu. Odśwież stronę lub wróć do listy.</p>
  </div></div>;

  const { workout, raw } = result;
  const providerName = workout.provider === "strava" ? "Strava" : "Garmin";
  const external = /^\d+$/.test(activityId) ? workout.provider === "strava"
    ? `https://www.strava.com/activities/${activityId}` : `https://connect.garmin.com/modern/activity/${activityId}` : null;
  const starters = [["drift", "Oceń dryf tętna"], ["segments", "Porównaj odcinki"], ["next", "Co z kolejnym treningiem?"]] as const;
  return <div className="screen-content">
    <div className="content mx-auto max-w-5xl min-w-0 px-5 py-5 sm:px-8 sm:py-8">
      <Link href="/activities" className={backClass}><ArrowLeft size={16} aria-hidden="true" /> Aktywności</Link>
      <header className="my-4 border-y border-[var(--line)] py-5">
        <p className="mb-2 text-xs tracking-wider text-[var(--muted)] uppercase">{activitySport(workout.sport_type)} · {providerName}</p>
        <h1 className="text-3xl leading-tight [overflow-wrap:anywhere] sm:text-5xl">{workout.name}</h1>
        <time dateTime={workout.start_date} className="mt-2 block text-sm tabular-nums text-[var(--muted)]">{activityDate.format(new Date(workout.start_date))}</time>
      </header>
      <Suspense fallback={<div role="status" aria-label="Ładowanie telemetrii" className="grid grid-cols-2 gap-4 sm:grid-cols-3"><Skeleton count={6} height="h-12" /></div>}>
        <Report workout={workout} raw={raw} />
      </Suspense>
      {/^[A-Za-z0-9_-]{1,64}$/.test(activityId) && <section aria-labelledby="debrief-title" className="mt-7 border-t border-[var(--line)] py-5">
        <h2 id="debrief-title" className="text-xl font-semibold">Omówienie po treningu</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">Otwórz odprawę z tym treningiem w kontekście. Pytanie możesz zmienić przed wysłaniem.</p>
        <Link href={coachEntry("workout", activityId, workout.provider)} className="mt-4 inline-flex min-h-11 items-center gap-2 bg-[var(--accent)] px-4 font-semibold text-[var(--accent-contrast)]!">
          Otwórz odprawę <ArrowRight size={17} aria-hidden="true" />
        </Link>
        <ul className="mt-3 flex flex-wrap gap-x-5">
          {starters.map(([entry, label]) => <li key={entry}><Link href={coachEntry(entry, activityId, workout.provider)} className="inline-flex min-h-11 items-center text-sm text-[var(--accent-ink)] underline underline-offset-4">{label}</Link></li>)}
        </ul>
      </section>}
      {external && <a className={backClass} href={external} target="_blank" rel="noreferrer">Zobacz w {providerName} <span className="sr-only">(nowa karta)</span></a>}
    </div>
  </div>;
}
