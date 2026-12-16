import { setTimeout as sleep } from "node:timers/promises";
import type { LanguageModelMiddleware } from "ai";
import type { AIProvider } from "./credentials";
import { googleFallbackModel } from "./models";

export function providerErrorDetails(error: unknown) {
  const visited = new Set<object>();
  const pending: unknown[] = [error];
  let statusCode: number | undefined;
  let providerStatus: string | undefined;
  let retryReason: string | undefined;
  const statuses = new Set([
    "RESOURCE_EXHAUSTED", "UNAVAILABLE", "NOT_FOUND", "UNAUTHENTICATED",
    "PERMISSION_DENIED", "INVALID_ARGUMENT", "DEADLINE_EXCEEDED", "INTERNAL",
  ]);
  const type = error instanceof Error ? error.name : "UnknownError";
  while (pending.length > 0 && visited.size < 64) {
    const value = pending.shift();
    if (typeof value !== "object" || value === null || visited.has(value)) continue;
    visited.add(value);
    const record = value as Record<string, unknown>;
    if (statusCode === undefined && typeof record.statusCode === "number"
      && Number.isInteger(record.statusCode) && record.statusCode >= 400 && record.statusCode <= 599) {
      statusCode = record.statusCode;
    }
    if (!providerStatus && typeof record.status === "string" && statuses.has(record.status)) providerStatus = record.status;
    if (!retryReason && typeof record.reason === "string"
      && ["maxRetriesExceeded", "errorNotRetryable", "abort"].includes(record.reason)) retryReason = record.reason;
    pending.push(record.lastError, record.cause, record.data, record.error);
    if (Array.isArray(record.errors)) pending.push(...record.errors.slice(-8).reverse());
  }
  return { type, statusCode, providerStatus, retryReason };
}

export function providerErrorCode(error: unknown) {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.message === "provider_timeout") return "provider_timeout";
    if (error.message === "chat_generation_empty") return "chat_generation_empty";
    if (error.message === "chat_generation_interrupted") return "chat_generation_interrupted";
  }
  const details = providerErrorDetails(error);
  if (details.statusCode === 429 || details.providerStatus === "RESOURCE_EXHAUSTED") return "provider_rate_limited";
  if (details.statusCode === 401 || details.providerStatus === "UNAUTHENTICATED") return "provider_auth_failed";
  if (details.statusCode === 403 || details.providerStatus === "PERMISSION_DENIED") return "provider_access_denied";
  if (details.statusCode === 404 || details.providerStatus === "NOT_FOUND") return "provider_model_not_found";
  if (details.statusCode === 400 || details.providerStatus === "INVALID_ARGUMENT") return "provider_invalid_request";
  if (details.statusCode === 408 || details.statusCode === 504 || details.providerStatus === "DEADLINE_EXCEEDED") return "provider_timeout";
  if ((details.statusCode !== undefined && details.statusCode >= 500) || details.providerStatus === "UNAVAILABLE") return "provider_unavailable";
  return "chat_unavailable";
}

export function isUnavailableProviderError(error: unknown) {
  const { statusCode, providerStatus } = providerErrorDetails(error);
  return statusCode === 503 || (statusCode === undefined && providerStatus === "UNAVAILABLE");
}

function googleRetryDelay(attemptIndex: number, signal?: AbortSignal) {
  const baseMs = attemptIndex === 0 ? 900 : attemptIndex === 1 ? 2200 : 5000;
  const jitterMs = attemptIndex === 0 ? Math.floor(Math.random() * 400) : attemptIndex === 1 ? Math.floor(Math.random() * 600) : Math.floor(Math.random() * 1000);
  return sleep(baseMs + jitterMs, undefined, { signal });
}

export function createGoogleContinuationRecovery() {
  let retryCount = 0;
  const retry = async (error: unknown, modelId: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    if (retryCount >= 2 || !isUnavailableProviderError(error)) return;
    console.warn("chat_google_continuation_retry", { modelId, code: "provider_unavailable", attemptIndex: retryCount });
    await googleRetryDelay(retryCount, signal);
    signal?.throwIfAborted();
    retryCount += 1;
    return { retry: true } as const;
  };
  const middleware: LanguageModelMiddleware = {
    async wrapStream({ doStream, params, model }) {
      try {
        return await doStream();
      } catch (error) {
        if (!await retry(error, model.modelId, params.abortSignal)) throw error;
        return doStream();
      }
    },
  };
  return {
    middleware,
    retryStream: retry,
  };
}

export async function runWithGoogleFallback<T>(
  provider: AIProvider,
  selectedModel: string,
  run: (modelId: string) => Promise<T>,
  hasPartialOutput: () => boolean,
  signal?: AbortSignal,
  fallbackChain?: string[],
) {
  if (provider !== "google") return run(selectedModel);

  const chain = [...new Set((fallbackChain && fallbackChain.length > 0 ? fallbackChain : [selectedModel, googleFallbackModel])
    .filter((id): id is string => typeof id === "string"))];
  let lastError: unknown;

  for (let modelIndex = 0; modelIndex < chain.length; modelIndex++) {
    const modelId = chain[modelIndex]!;
    signal?.throwIfAborted();

    for (let attemptIndex = 0; attemptIndex < 2; attemptIndex++) {
      signal?.throwIfAborted();
      try {
        return await run(modelId);
      } catch (error) {
        signal?.throwIfAborted();
        lastError = error;
        if (hasPartialOutput()) throw error;

        if (!isUnavailableProviderError(error)) {
          const switchable = ["provider_rate_limited", "provider_timeout", "chat_generation_empty"].includes(providerErrorCode(error));
          if (!switchable || modelIndex === chain.length - 1) throw error;
          break;
        }

        if (attemptIndex < 1) {
          console.warn("chat_google_model_retry", { modelId, code: "provider_unavailable", attemptIndex });
          await googleRetryDelay(attemptIndex, signal);
          signal?.throwIfAborted();
        }
      }
    }

    if (hasPartialOutput()) throw lastError;
    if (modelIndex < chain.length - 1) {
      console.warn("chat_google_model_fallback", { fromModel: chain[modelIndex]!, toModel: chain[modelIndex + 1]! });
    }
  }

  throw lastError ?? new Error("provider_unavailable");
}