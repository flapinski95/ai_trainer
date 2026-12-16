import type { AIProvider } from "@/backend/ai/credentials";
import { defaultChatModels, isChatModelForProvider } from "@/backend/ai/models";

const preferenceKey = "ai-trainer.chat-model";

export function readModelPreference(providers: AIProvider[]) {
  const fallbackProvider = providers[0] ?? "openai";
  const fallback = {
    provider: fallbackProvider,
    modelId: defaultChatModels[fallbackProvider],
  };
  if (typeof window === "undefined") return fallback;

  try {
    const stored = JSON.parse(window.localStorage.getItem(preferenceKey) ?? "null") as {
      provider?: AIProvider;
      modelId?: string;
    } | null;
    if (stored?.provider && providers.includes(stored.provider)) {
      return {
        provider: stored.provider,
        modelId: stored.modelId && isChatModelForProvider(stored.provider, stored.modelId)
          ? stored.modelId : defaultChatModels[stored.provider],
      };
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function saveModelPreference(provider: AIProvider, modelId: string) {
  try {
    window.localStorage.setItem(preferenceKey, JSON.stringify({ provider, modelId }));
  } catch {
    return;
  }
}