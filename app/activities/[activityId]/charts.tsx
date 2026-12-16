import type { ActivityStreams } from "@/backend/strava/detail";
import type { Workout } from "@/backend/workouts/model";
import { MetricValue } from "@/components/telemetry-metrics";
import { distanceNumber, duration, pace } from "../presentation";

type Stream = NonNullable<ActivityStreams["time"]>;
type Series = { label: string; unit: string; stream?: Stream; convert?: (value: number) => number | null; format?: (value: number) => string };

export function seriesPlot(stream: Stream, time: Stream | undefined, convert: NonNullable<Series["convert"]>) {
  const values = stream.data.map((value) => value === null ? null : convert(value));
  const first = time?.data[0];
  const last = time?.data.at(-1);
  const timed = first != null && last != null && last > first && time?.data.length === values.length
    && stream.series_type !== undefined && stream.series_type === time.series_type
    && stream.resolution === time.resolution
    && time.data.every((value, index, times) => value !== null && (index === 0 || value >= (times[index - 1] ?? Infinity)));
  const measured = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (measured.length < 2) return null;
  const min = measured.reduce((a, b) => Math.min(a, b));
  const max = measured.reduce((a, b) => Math.max(a, b));
  const stride = Math.max(1, Math.ceil(values.length / 300));
  const segments: string[] = [];
  let connected = false;
  let hasLine = false;
  for (const [index, value] of values.entries()) {
    if (value === null || !Number.isFinite(value)) {
      connected = false;
      continue;
    }
    if (connected && index % stride !== 0 && values[index + 1] != null) continue;
    const x = timed ? ((time.data[index] ?? first) - first) / (last - first) : index / (values.length - 1);
    const y = min === max ? 50 : 96 - (value - min) / (max - min) * 92;
    segments.push(`${connected ? "L" : "M"}${(x * 300).toFixed(2)} ${y.toFixed(2)}`);
    hasLine ||= connected;
    connected = true;
  }
  return hasLine ? { min, max, first: timed ? first : null, last: timed ? last : null, path: segments.join(" ") } : null;
}

function TelemetryChart({ label, unit, stream, time, convert = (value) => value, format = (value) => distanceNumber.format(value) }: Series & { time?: Stream }) {
  const plot = stream && seriesPlot(stream, time, convert);
  return <figure className="min-w-0 border-t border-[var(--line)] py-4">
    <figcaption className="mb-3 flex items-baseline justify-between gap-2 text-sm font-semibold">{label}<span className="text-xs font-normal text-[var(--muted)]">{unit}</span></figcaption>
    {!plot ? <p className="py-2 text-sm text-[var(--muted)]">Brak próbek do wykresu.</p> : <div role="img" aria-label={`${label}, zakres od ${format(plot.min)} do ${format(plot.max)} ${unit}. Oś pozioma: ${plot.first === null ? "postęp zapisu" : "czas od startu"}.`}>
      <div aria-hidden="true" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 tabular-nums">
        <div className="flex flex-col justify-between text-right text-xs text-[var(--muted)]">
          <span>{format(plot.max)}</span><span>{format(plot.min)}</span>
        </div>
        <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="h-24 w-full border-y border-[var(--line)] text-[var(--accent-ink)] sm:h-28">
          <path d="M0 50H300" className="stroke-[var(--line)]" vectorEffect="non-scaling-stroke" />
          <path d={plot.path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="col-start-2 mt-2 flex flex-wrap justify-between gap-x-2 text-xs text-[var(--muted)]">
          <span>{plot.first === null ? "Początek zapisu" : duration(plot.first)}</span>
          <span>{plot.last === null ? "Koniec zapisu" : duration(plot.last)}</span>
        </div>
      </div>
    </div>}
  </figure>;
}

function Zones({ label, zones }: { label: string; zones?: Workout["heartRateZones"] }) {
  const total = zones?.reduce((sum, row) => sum + row.seconds, 0) ?? 0;
  return <div className="min-w-0 border-t border-[var(--line)] py-4">
    <h3 className="mb-3 text-sm font-semibold">{label}</h3>
    {!zones || total <= 0 ? <p className="text-sm text-[var(--muted)]">Brak zarejestrowanego rozkładu.</p> : <ol aria-label={`${label} — strefy od 1 do 5`} className="grid gap-2">
      {[...zones].sort((a, b) => a.zone - b.zone).map(({ zone, seconds }) => <li key={zone} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-xs tabular-nums">
        <span>Z{zone}</span>
        <span aria-hidden="true" className="h-1.5 bg-[var(--line)]"><span className="block h-full bg-[var(--accent-ink)]" style={{ width: `${seconds * 100 / total}%`, opacity: 0.42 + zone * 0.11 }} /></span>
        <MetricValue value={duration(seconds)} />
      </li>)}
    </ol>}
  </div>;
}

export function ActivityCharts({ streams, running, heartRateZones, powerZones }: { streams: ActivityStreams; running: boolean; heartRateZones?: Workout["heartRateZones"]; powerZones?: Workout["powerZones"] }) {
  return <>
    <section className="mt-8" aria-labelledby="effort-title">
      <h2 id="effort-title" className="mb-4 text-xl font-semibold">Przebieg wysiłku</h2>
      <div className="grid gap-x-8 sm:grid-cols-2">
        <TelemetryChart label="Tętno" unit="bpm" stream={streams.heartrate} time={streams.time} />
        <TelemetryChart label={running ? "Tempo" : "Prędkość"} unit={running ? "min/km" : "km/h"} stream={streams.velocity_smooth} time={streams.time}
          convert={running ? (value) => value > 0 ? 1000 / value : null : (value) => value * 3.6} format={running ? pace : undefined} />
        <TelemetryChart label="Wysokość" unit="m" stream={streams.altitude} time={streams.time} />
        <TelemetryChart label="Moc" unit="W" stream={streams.watts} time={streams.time} />
      </div>
    </section>
    <section className="mt-6" aria-labelledby="zones-title">
      <h2 id="zones-title" className="mb-1 text-xl font-semibold">Strefy intensywności</h2>
      <p className="mb-4 text-xs text-[var(--muted)]">Czas zarejestrowany przez dostawcę w strefach 1–5.</p>
      <div className="grid gap-x-8 sm:grid-cols-2">
        <Zones label="Strefy tętna" zones={heartRateZones} />
        <Zones label="Strefy mocy" zones={powerZones} />
      </div>
    </section>
  </>;
}
