import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveThinkingProfile } from "./thinking-profile";

const ask = (content: string, hasFocusedActivity = false) =>
  resolveThinkingProfile([{ role: "user", content }], hasFocusedActivity);

test("short, open and vague questions default to deep reasoning", () => {
  for (const question of ["Jak idzie?", "Co sądzisz o mojej formie?", "Co dziś pojechać?", "Jak moja forma?", "Oceń ostatni tydzień", "Co sądzisz?", "How am I doing?", ""])
    assert.equal(ask(question), "deep", question);
});

test("purely definitional questions without personal context use the standard profile", () => {
  for (const question of ["Co to jest Aerobic Decoupling?", "Czym jest FTP?", "Jak działa HRV?", "Wyjaśnij pojęcie TSS", "What is normalized power?", "Define intensity factor", "Explain the concept of polarized training"])
    assert.equal(ask(question), "standard", question);
});

test("definitional questions combined with personal references stay deep", () => {
  for (const question of ["Co to jest Aerobic Decoupling i jaki był u mnie wczoraj?", "Czym jest FTP w moim przypadku?", "Co to jest TSS mojego ostatniego treningu?", "What is my FTP?", "What is decoupling in my last ride?", "Jak działa HRV dzisiaj?"])
    assert.equal(ask(question), "deep", question);
});

test("a focused activity or a long conceptual question forces deep reasoning", () => {
  assert.equal(ask("Co to jest Aerobic Decoupling?", true), "deep");
  assert.equal(ask(`Co to jest Aerobic Decoupling? ${"Opisz szczegółowo mechanizmy. ".repeat(6)}`), "deep");
});

test("conceptual prefixes must match whole words and only the latest user message counts", () => {
  assert.equal(ask("Definesz mi plan?"), "deep");
  assert.equal(resolveThinkingProfile([
    { role: "user", content: "Co to jest FTP?" },
    { role: "assistant", content: "FTP to..." },
    { role: "user", content: "A jak u mnie?" },
  ], false), "deep");
});
