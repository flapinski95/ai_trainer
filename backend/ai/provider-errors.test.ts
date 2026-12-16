import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateReadableStream, stepCountIs, streamText, tool, wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { chatAttemptTimeout, createChatToolCheckpoint } from "./chat-attempt";
import {
  createGoogleContinuationRecovery,
  isUnavailableProviderError,
  providerErrorCode,
  providerErrorDetails,
  runWithGoogleFallback,
} from "./provider-errors";

async function verifyContinuationRecovery(failureMode: "startup" | "stream") {
  let requests = 0;
  let computations = 0;
  let currentStep = 0;
  const failures = failureMode === "startup" ? 2 : 1;
  const unavailable = Object.assign(new Error("Unavailable"), { statusCode: 503 });
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 10, text: 10, reasoning: undefined },
  };
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      requests += 1;
      if (requests === 1) return { stream: simulateReadableStream({ chunks: [
        { type: "tool-call", toolCallId: "calculation", toolName: "runPython", input: "{}" },
        { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool-calls" } },
      ] }) };
      const result = prompt.flatMap((message) => message.role === "tool" ? message.content : [])
        .find((part) => part.type === "tool-result" && part.toolCallId === "calculation");
      assert.ok(result?.type === "tool-result");
      assert.deepEqual(result.output, { type: "json", value: { averageHr: 145 } });
      if (requests <= 1 + failures) {
        if (failureMode === "startup") throw unavailable;
        return { stream: simulateReadableStream({ chunks: [
          { type: "reasoning-start", id: "thought" },
          { type: "reasoning-delta", id: "thought", delta: "Reviewing the result" },
          { type: "error", error: unavailable },
        ] }) };
      }
      return { stream: simulateReadableStream({ chunks: [
        { type: "text-start", id: "answer" },
        { type: "text-delta", id: "answer", delta: "145 bpm" },
        { type: "text-end", id: "answer" },
        { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
      ] }) };
    },
  });
  const recovery = createGoogleContinuationRecovery();
  const continuation = wrapLanguageModel({ model, middleware: recovery.middleware });
  const result = streamText({
    model,
    prompt: "What was my average heart rate?",
    maxRetries: 0,
    streamRetries: 0,
    onStepStart: ({ stepNumber }) => { currentStep = stepNumber; },
    onError: ({ error }) => currentStep > 0 ? recovery.retryStream(error, model.modelId) : undefined,
    stopWhen: stepCountIs(3),
    prepareStep: ({ stepNumber }) => stepNumber > 0 ? { model: continuation } : undefined,
    tools: {
      runPython: tool({
        inputSchema: z.object({}),
        execute: () => {
          computations += 1;
          return { averageHr: 145 };
        },
      }),
    },
  });
  assert.equal(await result.text, "145 bpm");
  assert.equal(requests, 2 + failures);
  assert.equal(computations, 1);
}

for (const failureMode of ["startup", "stream"] as const) {
  test(`retries a Google 503 at ${failureMode} after a tool call without recomputing its result`, () =>
    verifyContinuationRecovery(failureMode));
}

test("Google retries and fallback reuse completed tool results without rerunning Python", async () => {
  const checkpoint = createChatToolCheckpoint();
  const attempts: string[] = [];
  let computations = 0;
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 10, text: 10, reasoning: undefined },
  };
  const result = await runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
    attempts.push(modelId);
    const { stepOffset, messages } = checkpoint.resume(modelId);
    assert.equal(stepOffset, attempts.length === 1 ? 0 : 1);
    const model = new MockLanguageModelV4({
      doStream: async ({ prompt }) => {
        const toolResult = prompt.flatMap((message) => message.role === "tool" ? message.content : [])
          .find((part) => part.type === "tool-result" && part.toolCallId === "calculation");
        if (attempts.length === 1 && !toolResult) return { stream: simulateReadableStream({ chunks: [
          { type: "tool-call", toolCallId: "calculation", toolName: "runPython", input: "{}",
            providerMetadata: { google: { thoughtSignature: "selected-model-signature" } } },
          { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool-calls" } },
        ] }) };
        assert.ok(toolResult?.type === "tool-result");
        assert.deepEqual(toolResult.output, { type: "json", value: { averageHr: 145 } });
        const toolCall = prompt.flatMap((message) => message.role === "assistant" ? message.content : [])
          .find((part) => part.type === "tool-call");
        assert.equal(toolCall?.providerOptions?.google?.thoughtSignature,
          modelId === "gemini-3.8-flash" ? "selected-model-signature" : undefined);
        if (attempts.length <= 2) throw Object.assign(new Error("Unavailable"), { statusCode: 503 });
        return { stream: simulateReadableStream({ chunks: [
          { type: "text-start", id: "answer" },
          { type: "text-delta", id: "answer", delta: "145 bpm" },
          { type: "text-end", id: "answer" },
          { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
        ] }) };
      },
    });
    const run = streamText({
      model,
      messages: [{ role: "user", content: "Analyse my training" }, ...messages],
      maxRetries: 0,
      stopWhen: stepCountIs(3 - stepOffset),
      onStepEnd: (step) => {
        if (step.finishReason === "tool-calls") checkpoint.record(modelId, step.response.messages);
      },
      tools: {
        runPython: tool({ inputSchema: z.object({}), execute: () => {
          computations += 1;
          return { averageHr: 145 };
        } }),
      },
    });
    let text = "";
    for await (const part of run.stream) {
      if (part.type === "error") throw part.error;
      if (part.type === "text-delta") text += part.text;
    }
    return text;
  }, () => false);
  assert.equal(result, "145 bpm");
  assert.equal(computations, 1);
  assert.deepEqual(attempts, ["gemini-3.8-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
});

test("deep attempts allow longer startup and silent reasoning but stay within the remaining deadline", () => {
  assert.deepEqual(chatAttemptTimeout("deep", 65_000), {
    totalMs: 60_000, stepMs: 45_000, firstChunkMs: 45_000, chunkMs: 45_000,
  });
  assert.deepEqual(chatAttemptTimeout("standard", 65_000), {
    totalMs: 20_000, stepMs: 20_000, firstChunkMs: 20_000, chunkMs: 15_000,
  });
  assert.deepEqual(chatAttemptTimeout("deep", 24_000), {
    totalMs: 24_000, stepMs: 24_000, firstChunkMs: 24_000, chunkMs: 24_000,
  });
});

test("a stalled Google continuation reaches the step deadline before the attempt deadline", async () => {
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 10, text: 10, reasoning: undefined },
  };
  let continuationStarted = false;
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt, abortSignal }) => {
      if (prompt.some((message) => message.role === "tool")) {
        continuationStarted = true;
        assert.ok(abortSignal);
        abortSignal.throwIfAborted();
        return new Promise((_, reject) => {
          abortSignal.addEventListener("abort", () => reject(abortSignal.reason), { once: true });
        });
      }
      return { stream: simulateReadableStream({ chunks: [
        { type: "tool-call", toolCallId: "calculation", toolName: "runPython", input: "{}" },
        { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool-calls" } },
      ] }) };
    },
  });
  const result = streamText({
    model,
    prompt: "Analyse my training",
    maxRetries: 0,
    timeout: { stepMs: 100, totalMs: 2000 },
    tools: { runPython: tool({ inputSchema: z.object({}), execute: () => ({ averageHr: 145 }) }) },
    stopWhen: stepCountIs(3),
  });
  let reason: string | undefined;
  for await (const part of result.stream) {
    if (part.type === "abort") reason = part.reason;
  }
  assert.equal(continuationStarted, true);
  assert.match(reason ?? "", /Step timeout/);
});

test("extracts safe diagnostics from the final nested retry failure without exposing request details", () => {
  const error = Object.assign(new Error("secret response body"), {
    name: "AI_RetryError",
    reason: "maxRetriesExceeded",
    errors: [{ statusCode: 503 }],
    lastError: { statusCode: 429, requestHeaders: { authorization: "secret key" },
      data: { error: { status: "RESOURCE_EXHAUSTED", message: "secret response" } } },
  });
  assert.deepEqual(providerErrorDetails(error), {
    type: "AI_RetryError", statusCode: 429, providerStatus: "RESOURCE_EXHAUSTED", retryReason: "maxRetriesExceeded",
  });
  assert.equal(providerErrorCode(error), "provider_rate_limited");
  assert.doesNotMatch(JSON.stringify(providerErrorDetails(error)), /secret/);
});

test("classifies authentication, access, model, timeout and availability errors", () => {
  const cases = [
    [401, "provider_auth_failed"], [403, "provider_access_denied"], [404, "provider_model_not_found"],
    [400, "provider_invalid_request"], [408, "provider_timeout"], [504, "provider_timeout"], [503, "provider_unavailable"],
  ] as const;
  for (const [statusCode, expected] of cases) assert.equal(providerErrorCode({ cause: { statusCode } }), expected);
  const cyclic: { cause?: unknown } = {};
  cyclic.cause = cyclic;
  assert.equal(providerErrorCode(cyclic), "chat_unavailable");
});

test("detects provider 503 errors nested in AI SDK retry errors", () => {
  assert.equal(
    isUnavailableProviderError({
      name: "AI_RetryError",
      errors: [{ name: "AI_APICallError", statusCode: 503 }],
    }),
    true,
  );
  assert.equal(
    isUnavailableProviderError({
      data: { error: { status: "UNAVAILABLE" } },
    }),
    true,
  );
});

test("does not classify unrelated provider failures as temporary unavailability", () => {
  assert.equal(
    isUnavailableProviderError({ statusCode: 404, data: { error: { status: "NOT_FOUND" } } }),
    false,
  );
  assert.equal(isUnavailableProviderError(new Error("network error")), false);
  assert.equal(isUnavailableProviderError({ lastError: { statusCode: 401 }, errors: [{ statusCode: 503 }] }), false);
});

test("retries a Google 503 on the selected model before falling back", async () => {
  const attempts: string[] = [];
  const result = await runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
    attempts.push(modelId);
    if (attempts.length === 1) throw { statusCode: 503 };
    return "recovered";
  }, () => false);
  assert.equal(result, "recovered");
  assert.deepEqual(attempts, ["gemini-3.8-flash", "gemini-3.8-flash"]);
});

test("falls back after the selected Google model exhausts its 503 retry", async () => {
  const attempts: string[] = [];
  const result = await runWithGoogleFallback(
    "google",
    "gemini-3.8-flash",
    async (modelId) => {
      attempts.push(modelId);
      if (modelId === "gemini-3.8-flash")
        throw { errors: [{ statusCode: 503 }] };
      return "fallback response";
    },
    () => false,
  );

  assert.equal(result, "fallback response");
  assert.deepEqual(attempts, ["gemini-3.8-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
});

test("retries the fallback once and surfaces its final 503 without looping", async () => {
  const attempts: string[] = [];
  const failure = { statusCode: 503 };
  await assert.rejects(runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
    attempts.push(modelId);
    throw failure;
  }, () => false), (error) => error === failure);
  assert.deepEqual(attempts, [
    "gemini-3.8-flash", "gemini-3.8-flash",
    "gemini-3.5-flash-lite", "gemini-3.5-flash-lite",
  ]);
});

test("cancellation during Google retry delay prevents further requests", async () => {
  const controller = new AbortController();
  const attempts: string[] = [];
  const promise = runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
    attempts.push(modelId);
    throw { statusCode: 503 };
  }, () => false, controller.signal);
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(promise, (error) => error instanceof Error && error.name === "AbortError");
  assert.deepEqual(attempts, ["gemini-3.8-flash"]);
});

test("does not retry or fall back on a permanent final error after an earlier 503", async () => {
  const attempts: string[] = [];
  await assert.rejects(runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
    attempts.push(modelId);
    throw { lastError: { statusCode: 401 }, errors: [{ statusCode: 503 }] };
  }, () => false));
  assert.deepEqual(attempts, ["gemini-3.8-flash"]);
});

test("falls back from a rate-limited Google model to Flash-Lite", async () => {
  const failures: unknown[] = [
    { statusCode: 429 },
    { name: "AI_RetryError", lastError: { statusCode: 429 } },
    { data: { error: { status: "RESOURCE_EXHAUSTED" } } },
    { errors: [{ data: { error: { status: "RESOURCE_EXHAUSTED" } } }] },
  ];
  for (const failure of failures) {
    const attempts: string[] = [];
    const result = await runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
      attempts.push(modelId);
      if (modelId === "gemini-3.8-flash") throw failure;
      return "fallback response";
    }, () => false);
    assert.equal(result, "fallback response");
    assert.deepEqual(attempts, ["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  }
});

test("does not switch models after partial output, for another provider, or for permanent failures", async () => {
  const cases = [
    { provider: "google" as const, model: "gemini-3.8-flash", partial: true, error: { statusCode: 429 } },
    { provider: "openai" as const, model: "gpt-6.1-sol", partial: false, error: { statusCode: 429 } },
    ...[400, 401, 403, 404].map((statusCode) => ({
      provider: "google" as const, model: "gemini-3.8-flash", partial: false, error: { statusCode },
    })),
    { provider: "google" as const, model: "gemini-3.5-flash-lite", partial: false, error: { statusCode: 429 } },
  ];
  for (const scenario of cases) {
    const attempts: string[] = [];
    await assert.rejects(runWithGoogleFallback(scenario.provider, scenario.model, async (modelId) => {
      attempts.push(modelId);
      throw scenario.error;
    }, () => scenario.partial));
    assert.deepEqual(attempts, [scenario.model]);
  }
});

test("returns the fallback failure without looping if both Google models are rate limited", async () => {
  const attempts: string[] = [];
  const fallbackError = new Error("fallback quota exhausted");
  await assert.rejects(runWithGoogleFallback("google", "gemini-3.8-flash", async (modelId) => {
    attempts.push(modelId);
    if (modelId === "gemini-3.8-flash") throw { statusCode: 429 };
    throw fallbackError;
  }, () => false), (error) => error === fallbackError);
  assert.deepEqual(attempts, ["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
});

test("does not fall back after partial output or for other providers and errors", async () => {
  const attempts: string[] = [];
  const run = async (modelId: string) => {
    attempts.push(modelId);
    throw { statusCode: 503 };
  };

  await assert.rejects(
    runWithGoogleFallback("google", "gemini-3.8-flash", run, () => true),
  );
  await assert.rejects(
    runWithGoogleFallback("openai", "gpt-6.1-sol", run, () => false),
  );
  assert.deepEqual(attempts, ["gemini-3.8-flash", "gpt-6.1-sol"]);
});