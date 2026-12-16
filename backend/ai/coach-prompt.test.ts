import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const route = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8");

test("coach gathers evidence before computing all required metrics in one Python call", () => {
  assert.match(route, /Fetch all missing evidence first\. In a single \\`runPython\\` call/);
  assert.match(route, /comparisons across workouts, Pw:HR, NP, IF, cadence, and trends/);
});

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

test("coach eliminates empty compliments and enforces hard metrics", () => {
  assert.match(route, /Ban empty compliments, vague praise/);
  assert.match(route, /always cite exact measurements with units and time ranges/);
  assert.match(route, /never approximate or describe/);
});

test("coach distinguishes activity names from individual strava segments", () => {
  assert.match(route, /Activity Name vs\. Strava Segment/);
  assert.match(route, /training unit title.*route name.*not a single Strava segment/s);
  assert.match(route, /unless data comes directly from segment_efforts or getHistoricalSegmentEfforts/);
});

test("coach provides concrete watts and bpm targets instead of generic percentages", () => {
  assert.match(route, /Forbid generic percentage-based intensity recommendations/);
  assert.match(route, /concrete target ranges in watts/);
  assert.match(route, /Z2, heart rate 120–140 bpm/);
  assert.match(route, /Z3 \(Tempo\), 150 W sustained/);
  assert.match(route, /5×5 min at FTP \(220 W\)/);
});

test("coach always specifies cadence targets with neuromuscular context", () => {
  assert.match(route, /high cadence \(95–100 rpm\) and single-leg drills raise neuromuscular stimulus/);
  assert.match(route, /lower cadence \(90–92 rpm\) focuses glycolytic demands/);
  assert.match(route, /not "easy" metabolically/);
});

test("coach includes aerobic decoupling percentage in exact terms", () => {
  assert.match(route, /Quote the exact aerobic decoupling percentage/);
  assert.match(route, /\+3\.2% drift/);
});

test("coach recommends next session with compact specification table", () => {
  assert.match(route, /Each next training session recommendation must end with a compact specification/);
  assert.match(route, /Type and Duration/);
  assert.match(route, /Z2 \/ 90 min/);
  assert.match(route, /Target Power Range/);
  assert.match(route, /Target Cadence/);
  assert.match(route, /Modification Condition/);
});
