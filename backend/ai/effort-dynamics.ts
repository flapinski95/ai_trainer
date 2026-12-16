type Stream = { data: (number | null)[] };
export type EffortStreams = Partial<Record<"time" | "heartrate" | "cadence" | "watts" | "velocity_smooth" | "distance", Stream>>;

export type EffortDynamicsInput = {
  streams: EffortStreams;
  running: boolean;
  powerMeasured: boolean;
  cadenceMultiplier?: number;
};

export type EffortSegment = {
  moving_time_s: number;
  avg_speed_kmh?: number;
  avg_pace?: string;
  avg_pace_s_per_km?: number;
  avg_power_w?: number;
  normalized_power_w?: number;
  avg_hr_bpm?: number;
  avg_cadence?: number;
};

export type CadenceDynamics = {
  unit: "spm" | "rpm";
  first_quarter?: number;
  last_quarter?: number;
  change_pct?: number;
  variability_cv_pct?: number;
};

export type EffortDynamics = {
  basis: "moving_time_halves";
  moving_time_s: number;
  samples: number;
  first_half: EffortSegment;
  second_half: EffortSegment;
  split_metric?: "pace" | "speed" | "power";
  split_change_pct?: number;
  split_type?: "negative" | "positive" | "even";
  hr_change_bpm?: number;
  hr_change_pct?: number;
  aerobic_decoupling_pct?: number;
  decoupling_basis?: "speed_per_hr" | "power_per_hr";
  efficiency_factor?: number;
  efficiency_factor_unit?: "W/bpm" | "m_per_min/bpm";
  avg_hr_bpm?: number;
  peak_hr_bpm?: number;
  avg_to_peak_hr_pct?: number;
  cadence?: CadenceDynamics;
};

type Sample = { dt: number; position: number; speed?: number; hr?: number; power?: number; cadence?: number };
type NumericKey = "speed" | "hr" | "power" | "cadence";

const maximumGapSeconds = 30;
const minimumMovingSeconds = 300;
const minimumCoverage = 0.5;

function finite(value: number | null | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function round(value: number | undefined, digits = 1): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function percentChange(from: number | undefined, to: number | undefined): number | undefined {
  return from !== undefined && to !== undefined && from > 0 ? (to - from) / from * 100 : undefined;
}

function paceLabel(secondsPerKm: number): string {
  const seconds = Math.round(secondsPerKm);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min/km`;
}

function weightedMean(samples: Sample[], key: NumericKey, positiveOnly: boolean): number | undefined {
  const total = samples.reduce((sum, sample) => sum + sample.dt, 0);
  let weight = 0;
  let sum = 0;
  for (const sample of samples) {
    const value = sample[key];
    if (value === undefined || (positiveOnly && value <= 0)) continue;
    weight += sample.dt;
    sum += value * sample.dt;
  }
  return total > 0 && weight / total >= minimumCoverage ? sum / weight : undefined;
}

function coefficientOfVariation(samples: Sample[], key: NumericKey): number | undefined {
  const mean = weightedMean(samples, key, true);
  if (mean === undefined || mean <= 0) return undefined;
  let weight = 0;
  let variance = 0;
  for (const sample of samples) {
    const value = sample[key];
    if (value === undefined || value <= 0) continue;
    weight += sample.dt;
    variance += (value - mean) ** 2 * sample.dt;
  }
  return weight > 0 ? Math.sqrt(variance / weight) / mean * 100 : undefined;
}

function normalizedPower(samples: Sample[]): number | undefined {
  const seconds: number[] = [];
  for (const sample of samples) {
    if (sample.power === undefined) continue;
    const repeat = Math.max(1, Math.round(sample.dt));
    for (let index = 0; index < repeat; index += 1) seconds.push(sample.power);
  }
  if (seconds.length < 60) return undefined;
  let window = 0;
  let fourth = 0;
  let count = 0;
  for (const [index, value] of seconds.entries()) {
    window += value;
    if (index >= 30) window -= seconds[index - 30]!;
    if (index >= 29) {
      fourth += (window / 30) ** 4;
      count += 1;
    }
  }
  return count ? (fourth / count) ** 0.25 : undefined;
}

function summarize(samples: Sample[], running: boolean, powerMeasured: boolean): EffortSegment {
  const speed = weightedMean(samples, "speed", false);
  const pace = running && speed !== undefined && speed > 0 ? 1000 / speed : undefined;
  return {
    moving_time_s: Math.round(samples.reduce((sum, sample) => sum + sample.dt, 0)),
    avg_speed_kmh: round(speed === undefined ? undefined : speed * 3.6),
    avg_pace: pace === undefined ? undefined : paceLabel(pace),
    avg_pace_s_per_km: round(pace, 0),
    avg_power_w: powerMeasured ? round(weightedMean(samples, "power", false), 0) : undefined,
    normalized_power_w: powerMeasured ? round(normalizedPower(samples), 0) : undefined,
    avg_hr_bpm: round(weightedMean(samples, "hr", true)),
    avg_cadence: round(weightedMean(samples, "cadence", true)),
  };
}

export function computeEffortDynamics(input: EffortDynamicsInput): EffortDynamics | undefined {
  const { streams, running, powerMeasured } = input;
  const time = streams.time?.data;
  if (!time || time.length < 20) return undefined;
  const size = time.length;
  const aligned = (stream: Stream | undefined) => stream?.data.length === size ? stream.data : undefined;
  const velocity = aligned(streams.velocity_smooth);
  const distance = aligned(streams.distance);
  const heartRate = aligned(streams.heartrate);
  const cadence = aligned(streams.cadence);
  const power = powerMeasured ? aligned(streams.watts) : undefined;
  const multiplier = input.cadenceMultiplier ?? 1;
  const hasSpeed = Boolean(velocity || distance);
  const stoppedBelow = running ? 0.5 : 1;
  const samples: Sample[] = [];
  let position = 0;
  for (let index = 0; index < size - 1; index += 1) {
    const start = finite(time[index]);
    const end = finite(time[index + 1]);
    if (start === undefined || end === undefined) continue;
    const dt = end - start;
    if (dt <= 0 || dt > maximumGapSeconds) continue;
    const startDistance = finite(distance?.[index]);
    const endDistance = finite(distance?.[index + 1]);
    const speed = finite(velocity?.[index])
      ?? (startDistance !== undefined && endDistance !== undefined && endDistance >= startDistance ? (endDistance - startDistance) / dt : undefined);
    if (hasSpeed && speed !== undefined && speed < stoppedBelow) continue;
    const cadenceValue = finite(cadence?.[index]);
    samples.push({
      dt,
      position: position + dt / 2,
      speed,
      hr: finite(heartRate?.[index]),
      power: finite(power?.[index]),
      cadence: cadenceValue === undefined ? undefined : cadenceValue * multiplier,
    });
    position += dt;
  }
  const movingTime = position;
  if (movingTime < minimumMovingSeconds || samples.length < 20) return undefined;
  const firstHalf = samples.filter((sample) => sample.position < movingTime / 2);
  const secondHalf = samples.filter((sample) => sample.position >= movingTime / 2);
  const first = summarize(firstHalf, running, powerMeasured);
  const second = summarize(secondHalf, running, powerMeasured);
  const overall = summarize(samples, running, powerMeasured);
  const firstSpeed = weightedMean(firstHalf, "speed", false);
  const secondSpeed = weightedMean(secondHalf, "speed", false);
  const usePower = powerMeasured && !running && first.avg_power_w !== undefined && second.avg_power_w !== undefined;
  const splitMetric = usePower ? "power" as const : firstSpeed !== undefined && secondSpeed !== undefined ? running ? "pace" as const : "speed" as const : undefined;
  const performanceChange = splitMetric === "power" ? percentChange(first.avg_power_w, second.avg_power_w)
    : splitMetric ? percentChange(firstSpeed, secondSpeed) : undefined;
  const splitChange = splitMetric === "pace" && firstSpeed && secondSpeed ? percentChange(1000 / firstSpeed, 1000 / secondSpeed) : performanceChange;
  const output = (segment: EffortSegment, speed: number | undefined) => usePower
    ? segment.normalized_power_w ?? segment.avg_power_w
    : speed === undefined ? undefined : speed * 60;
  const firstOutput = output(first, firstSpeed);
  const secondOutput = output(second, secondSpeed);
  const firstEfficiency = firstOutput !== undefined && first.avg_hr_bpm ? firstOutput / first.avg_hr_bpm : undefined;
  const secondEfficiency = secondOutput !== undefined && second.avg_hr_bpm ? secondOutput / second.avg_hr_bpm : undefined;
  const decoupling = firstEfficiency !== undefined && secondEfficiency !== undefined && firstEfficiency > 0
    ? (firstEfficiency - secondEfficiency) / firstEfficiency * 100 : undefined;
  const overallSpeed = weightedMean(samples, "speed", false);
  const overallOutput = usePower ? overall.normalized_power_w ?? overall.avg_power_w : overallSpeed === undefined ? undefined : overallSpeed * 60;
  const efficiency = overallOutput !== undefined && overall.avg_hr_bpm ? overallOutput / overall.avg_hr_bpm : undefined;
  const peakHeartRate = heartRate?.reduce<number | undefined>((peak, value) => {
    const sample = finite(value);
    return sample !== undefined && sample > 0 && (peak === undefined || sample > peak) ? sample : peak;
  }, undefined);
  const quarter = (index: number) => samples.filter((sample) => Math.min(3, Math.floor(sample.position / (movingTime / 4))) === index);
  const firstQuarterCadence = weightedMean(quarter(0), "cadence", true);
  const lastQuarterCadence = weightedMean(quarter(3), "cadence", true);
  const cadenceVariability = coefficientOfVariation(samples, "cadence");
  const hasCadence = firstQuarterCadence !== undefined || lastQuarterCadence !== undefined || cadenceVariability !== undefined;
  return {
    basis: "moving_time_halves",
    moving_time_s: Math.round(movingTime),
    samples: samples.length,
    first_half: first,
    second_half: second,
    split_metric: splitMetric,
    split_change_pct: round(splitChange),
    split_type: performanceChange === undefined ? undefined : Math.abs(performanceChange) < 1 ? "even" : performanceChange > 0 ? "negative" : "positive",
    hr_change_bpm: first.avg_hr_bpm !== undefined && second.avg_hr_bpm !== undefined ? round(second.avg_hr_bpm - first.avg_hr_bpm) : undefined,
    hr_change_pct: round(percentChange(first.avg_hr_bpm, second.avg_hr_bpm)),
    aerobic_decoupling_pct: round(decoupling),
    decoupling_basis: decoupling === undefined ? undefined : usePower ? "power_per_hr" : "speed_per_hr",
    efficiency_factor: round(efficiency, 2),
    efficiency_factor_unit: efficiency === undefined ? undefined : usePower ? "W/bpm" : "m_per_min/bpm",
    avg_hr_bpm: overall.avg_hr_bpm,
    peak_hr_bpm: peakHeartRate,
    avg_to_peak_hr_pct: overall.avg_hr_bpm !== undefined && peakHeartRate ? round(overall.avg_hr_bpm / peakHeartRate * 100) : undefined,
    cadence: hasCadence ? {
      unit: running ? "spm" : "rpm",
      first_quarter: round(firstQuarterCadence),
      last_quarter: round(lastQuarterCadence),
      change_pct: round(percentChange(firstQuarterCadence, lastQuarterCadence)),
      variability_cv_pct: round(cadenceVariability),
    } : undefined,
  };
}
