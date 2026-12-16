import type { ModelMessage } from "ai";
import type { ThinkingProfile } from "./thinking-profile";

export function chatAttemptTimeout(profile: ThinkingProfile, remainingMs: number) {
  const totalMs = Math.min(profile === "deep" ? 60_000 : 20_000, remainingMs);
  const stepMs = Math.min(profile === "deep" ? 45_000 : 20_000, totalMs);
  return { totalMs, stepMs, firstChunkMs: stepMs, chunkMs: Math.min(profile === "deep" ? 45_000 : 15_000, stepMs) };
}

export function createChatToolCheckpoint() {
  const steps: Array<{ modelId: string; messages: ModelMessage[] }> = [];
  return {
    record(modelId: string, messages: ModelMessage[]) {
      steps.push({ modelId, messages });
    },
    resume(modelId: string) {
      return {
        stepOffset: steps.length,
        messages: steps.flatMap((step) => step.modelId === modelId ? step.messages : step.messages.map((message): ModelMessage => {
          if (message.role !== "assistant" || typeof message.content === "string") return message;
          return {
            ...message,
            providerOptions: undefined,
            content: message.content.flatMap((part): typeof message.content => {
              if (part.type === "reasoning" || part.type === "reasoning-file") return [];
              return ["providerOptions" in part ? { ...part, providerOptions: undefined } : part];
            }),
          };
        })),
      };
    },
  };
}
