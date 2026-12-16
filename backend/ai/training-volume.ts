import { activityDiscipline } from "../workouts/activities";

type Activity = { timestamp: number; data: Record<string, unknown> };

function measure(values: unknown[]) {
  const recorded = values.filter((value): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0);
  return {
    total: recorded.length ? recorded.reduce((sum, value) => sum + value, 0) : null,
    activitiesWithValue: recorded.length,
  };
}

export function summarizeTrainingVolume(activities: readonly Activity[]) {
  const groups: Record<"cycling" | "running" | "other", Activity[]> = {
    cycling: [], running: [], other: [],
  };
  for (const activity of activities) {
    const sport = activity.data.sport_type ?? activity.data.activityType ?? activity.data.type;
    groups[typeof sport === "string" ? activityDiscipline(sport) : "other"].push(activity);
  }
  return Object.entries(groups).filter(([, rows]) => rows.length).map(([discipline, rows]) => ({
    discipline,
    activityCount: rows.length,
    distance_m: measure(rows.map(({ data }) => data.distance ?? data.distanceInMeters)),
    movingTime_s: measure(rows.map(({ data }) => data.moving_time)),
    elevationGain_m: measure(rows.map(({ data }) => data.total_elevation_gain ?? data.elevationGain
      ?? data.totalElevationGainInMeters ?? data.elevationGainInMeters)),
  }));
}
