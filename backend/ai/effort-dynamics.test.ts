import assert from "node:assert/strict";
import { test } from "node:test";
import { computeEffortDynamics } from "./effort-dynamics";

const series = (count: number, value: (index: number) => number | null) => ({ data: Array.from({ length: count }, (_, index) => value(index)) });

test("running halves expose negative split, heart rate drift, decoupling and cadence drift", () => {
  const count = 361;
  const dynamics = computeEffortDynamics({
    running: true,
    powerMeasured: false,
    cadenceMultiplier: 2,
    streams: {
      time: series(count, (index) => index * 10),
      velocity_smooth: series(count, (index) => index < 180 ? 3 : 3.3),
      heartrate: series(count, (index) => index < 180 ? 140 : 160),
      cadence: series(count, (index) => index < 90 ? 86 : index >= 270 ? 82 : 84),
    },
  });
  assert.ok(dynamics);
  assert.equal(dynamics.moving_time_s, 3600);
  assert.equal(dynamics.first_half.avg_pace, "5:33 min/km");
  assert.equal(dynamics.second_half.avg_pace, "5:03 min/km");
  assert.equal(dynamics.split_type, "negative");
  assert.equal(dynamics.split_change_pct, -9.1);
  assert.equal(dynamics.hr_change_bpm, 20);
  assert.equal(dynamics.aerobic_decoupling_pct, 3.8);
  assert.equal(dynamics.decoupling_basis, "speed_per_hr");
  assert.equal(dynamics.avg_to_peak_hr_pct, 93.8);
  assert.deepEqual(dynamics.cadence && [dynamics.cadence.unit, dynamics.cadence.first_quarter, dynamics.cadence.last_quarter, dynamics.cadence.change_pct],
    ["spm", 172, 164, -4.7]);
});

test("stops and long gaps are excluded and unmeasured power is ignored", () => {
  const count = 200;
  const dynamics = computeEffortDynamics({
    running: false,
    powerMeasured: false,
    streams: {
      time: series(count, (index) => index * 5 + (index >= 100 ? 600 : 0)),
      velocity_smooth: series(count, (index) => index >= 40 && index < 60 ? 0 : 8),
      heartrate: series(count, () => 130),
      watts: series(count, () => 200),
    },
  });
  assert.ok(dynamics);
  assert.equal(dynamics.moving_time_s, 890);
  assert.equal(dynamics.split_metric, "speed");
  assert.equal(dynamics.split_type, "even");
  assert.equal(dynamics.first_half.avg_power_w, undefined);
  assert.equal(dynamics.efficiency_factor_unit, "m_per_min/bpm");
});

test("measured cycling power uses power for splits and decoupling", () => {
  const count = 721;
  const dynamics = computeEffortDynamics({
    running: false,
    powerMeasured: true,
    streams: {
      time: series(count, (index) => index * 5),
      watts: series(count, (index) => index < 360 ? 200 : 180),
      heartrate: series(count, () => 140),
    },
  });
  assert.ok(dynamics);
  assert.equal(dynamics.split_metric, "power");
  assert.equal(dynamics.split_type, "positive");
  assert.equal(dynamics.decoupling_basis, "power_per_hr");
  assert.equal(dynamics.aerobic_decoupling_pct, 10);
  assert.equal(dynamics.efficiency_factor_unit, "W/bpm");
});

test("short or unaligned streams yield no dynamics", () => {
  assert.equal(computeEffortDynamics({ running: true, powerMeasured: false, streams: { time: series(10, (index) => index) } }), undefined);
  assert.equal(computeEffortDynamics({ running: true, powerMeasured: false,
    streams: { time: series(100, (index) => index), heartrate: series(100, () => 150) } }), undefined);
});
