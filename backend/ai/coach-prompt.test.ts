import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const route = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8");

test("coach distinguishes single-source history from a complete multi-provider record", () => {
  assert.match(route, /History uses a single source/);
  assert.match(route, /zero with missing measurements is not a measured zero/);
});

test("coach requires matched workload and heart rate to infer drift", () => {
  assert.match(route, /Without <effort_dynamics status="computed">, do not claim drift from average HR alone/);
  assert.match(route, /It does not provide a pace or speed stream/);
  assert.match(route, /Do not use cadence as a pace substitute/);
});

test("coach answers in the athlete's language without reciting the activity card", () => {
  assert.match(route, /Always reply in the language of the athlete's latest message/);
  assert.doesNotMatch(route, /Pisz po polsku/);
  assert.match(route, /bez przepisywania suchego dystansu i czasu z nagłówka karty treningu/);
  assert.match(route, /### Plan na kolejną jednostkę/);
});
