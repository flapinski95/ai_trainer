import { Check, CircleAlert, Minus } from "lucide-react";
import type { UIMessage } from "ai";
import styles from "./chat.module.css";

export type ThinkingStage = "telemetry" | "recovery" | "details" | "computation" | "recommendations";
export type ThinkingProgress = {
  stage: ThinkingStage;
  recoveryDays?: number;
  workouts?: number;
};
export type CoachMessage = UIMessage<unknown, { thinking: ThinkingProgress }>;

const labels: Record<ThinkingStage, string> = {
  telemetry: "Odczyt profilu i telemetrii",
  recovery: "Porównanie danych o regeneracji",
  details: "Pobieranie szczegółów treningu",
  computation: "Obliczanie metryk",
  recommendations: "Przygotowanie zaleceń",
};

export function ThinkingStepper({ progress, complete = false, failed = false }: { progress: ThinkingProgress; complete?: boolean; failed?: boolean }) {
  return (
    <div className={`${styles.thinking} ${complete ? styles.analyzed : failed ? styles.interrupted : ""}`}
      role="status" aria-live="polite">
      {complete ? <Check size={13} aria-hidden="true" /> : failed ? <CircleAlert size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
      <span>{complete ? "Trener pisze odpowiedź" : failed ? "Analiza przerwana" : labels[progress.stage]}</span>
    </div>
  );
}