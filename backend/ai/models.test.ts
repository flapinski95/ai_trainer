import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chatModels,
  defaultChatModels,
  isChatModelForProvider,
} from "./models";
import { readModelPreference } from "../../app/ai-model-preferences";

test("lists current text chat models for every supported AI provider", () => {
  assert.deepEqual(
    Object.keys(chatModels).sort(),
    ["anthropic", "google", "openai"],
  );
  assert.ok(chatModels.openai.some((model) => model.id === "gpt-6-luna"));
  assert.ok(chatModels.anthropic.some((model) => model.id === "claude-haiku-5-5"));
  assert.ok(chatModels.google.some((model) => model.id === "gemini-3.8-flash"));
});

test("accepts only model IDs listed for the selected provider", () => {
  for (const model of ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen"])
    assert.equal(isChatModelForProvider("google", model), true);
  assert.equal(isChatModelForProvider("google", "gemini-4-argon"), false);
  assert.equal(isChatModelForProvider("google", "gpt-6-astra"), false);
  assert.equal(isChatModelForProvider("openai", "unlisted-model"), false);
});

test("a removed saved model falls back within its provider instead of switching providers", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: { getItem: () => JSON.stringify({ provider: "google", modelId: "gemini-4-argon" }) } },
  });
  try {
    assert.deepEqual(readModelPreference(["openai", "google"]), {
      provider: "google", modelId: defaultChatModels.google,
    });
    assert.deepEqual(readModelPreference(["openai"]), {
      provider: "openai", modelId: defaultChatModels.openai,
    });
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("defaults to the balanced model for each provider", () => {
  assert.equal(defaultChatModels.openai, "gpt-6.1-sol");
  assert.equal(defaultChatModels.anthropic, "claude-sonnet-5-5");
  assert.equal(defaultChatModels.google, "gemini-3.8-flash");
  for (const provider of Object.keys(defaultChatModels) as (keyof typeof chatModels)[])
    assert.ok(isChatModelForProvider(provider, defaultChatModels[provider]));
});