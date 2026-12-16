import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeTrainingVolume } from "./training-volume";

test("keeps running and cycling volume separate, with coverage for each measure", () => {
  const result = summarizeTrainingVolume([
    { timestamp: 1, data: { sport_type: "Ride", distance: 30_000, moving_time: 3600, total_elevation_gain: 0 } },
    { timestamp: 2, data: { sport_type: "VirtualRide", distance: 20_000, moving_time: 2400 } },
    { timestamp: 3, data: { activityType: "trail_running", distanceInMeters: 10_000, durationInSeconds: 3600 } },
  ]);
  assert.deepEqual(result, [
    { discipline: "cycling", activityCount: 2, distance_m: { total: 50_000, activitiesWithValue: 2 },
      movingTime_s: { total: 6000, activitiesWithValue: 2 }, elevationGain_m: { total: 0, activitiesWithValue: 1 } },
    { discipline: "running", activityCount: 1, distance_m: { total: 10_000, activitiesWithValue: 1 },
      movingTime_s: { total: null, activitiesWithValue: 0 }, elevationGain_m: { total: null, activitiesWithValue: 0 } },
  ]);
});

test("does not treat empty or invalid observations as measured zero", () => {
  assert.deepEqual(summarizeTrainingVolume([]), []);
  const [group] = summarizeTrainingVolume([
    { timestamp: 1, data: { distance: -20, moving_time: Infinity } },
  ]);
  assert.equal(group?.distance_m.total, null);
  assert.equal(group?.movingTime_s.activitiesWithValue, 0);
});
