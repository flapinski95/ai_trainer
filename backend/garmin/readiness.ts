import type { DailyValues } from "./daily-metrics";

export function recoveryBaseline(history: DailyValues[]) {
  function baseline(key: "hrvLastNightAverage" | "restingHeartRate") {
    const values = history.flatMap((day) => day[key] === undefined ? [] : [day[key]]);
    return values.length >= 3 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  }
  return { hrv: baseline("hrvLastNightAverage"), rhr: baseline("restingHeartRate") };
}

export function recoverySignals(current: DailyValues, baseline?: ReturnType<typeof recoveryBaseline>) {
  const { hrv = null, rhr = null } = baseline ?? {};
  return {
    lowBattery: current.bodyBattery !== undefined && current.bodyBattery < 55,
    lowHrv: hrv !== null && current.hrvLastNightAverage !== undefined && current.hrvLastNightAverage <= hrv * 0.9,
    highRhr: rhr !== null && current.restingHeartRate !== undefined && current.restingHeartRate - rhr >= 5,
  };
}
