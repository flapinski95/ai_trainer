import assert from "node:assert/strict";
import { test } from "node:test";
import { seriesPlot } from "./charts";

test("altitude keeps negative values, uses aligned time and breaks on missing samples", () => {
  const plot = seriesPlot({ series_type: "distance", data: [-10, -5, null, 8, 7] },
    { series_type: "distance", data: [0, 5, 10, 20, 30] }, (value) => value);
  assert.ok(plot);
  assert.deepEqual([plot.min, plot.max, plot.first, plot.last], [-10, 8, 0, 30]);
  assert.equal(plot.path, "M0.00 96.00 L50.00 70.44 M200.00 4.00 L300.00 9.11");
});

test("pace never draws a line across a stop and falls back when times are not aligned", () => {
  const toPace = (value: number) => value > 0 ? 1000 / value : null;
  assert.equal(seriesPlot({ data: [2, 0, 2] }, undefined, toPace), null);
  const plot = seriesPlot({ series_type: "time", data: [4, 5] },
    { series_type: "time", data: [0, 30, 60] }, toPace);
  assert.ok(plot);
  assert.equal(plot.first, null);
  assert.deepEqual([plot.min, plot.max], [200, 250]);
});
