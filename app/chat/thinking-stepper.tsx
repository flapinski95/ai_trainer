import { Check, CircleAlert, Minus, Sparkles } from "lucide-react";
import React from "react";
import type { UIMessage } from "ai";
import styles from "./chat.module.css";

export type ThinkingStage = "telemetry" | "recovery" | "details" | "computation" | "reasoning";
export type ReasoningStep = {
  id: string;
  type: "reasoning" | "tool";
  content: string;
  status: "ongoing" | "complete" | "failed";
  toolName?: string;
};
export type ThinkingProgress = {
  stage: ThinkingStage;
  recoveryDays?: number;
  workouts?: number;
  reasoningSteps?: ReasoningStep[];
  currentReasoningText?: string;
};
export type CoachMessage = UIMessage<unknown, { thinking: ThinkingProgress }>;

const stageLabels: Record<ThinkingStage, string> = {
  telemetry: "Odczyt profilu i telemetrii",
  recovery: "Porównanie danych o regeneracji",
  details: "Pobieranie szczegółów treningu",
  computation: "Obliczanie metryk",
  reasoning: "Głębokie rozumowanie",
};

const toolLabels: Record<string, string> = {
  getAthleteTrainingLoadHistory: "Pobieram historię obciążeń treningowych",
  requestActivityDetails: "Pobieram szczegóły i strumienie aktywności",
  getHistoricalSegmentEfforts: "Sprawdzam historyczne próby na segmencie",
  runPython: "Przeliczam metryki fizjologiczne w Pythonie",
};

function getToolDescription(toolName: string): string {
  return toolLabels[toolName] ?? `Wykonuję narzędzie: ${toolName}`;
}

export function ThinkingStepper({ progress, complete = false, failed = false }: { progress: ThinkingProgress; complete?: boolean; failed?: boolean }) {
  const hasSteps = progress.reasoningSteps && progress.reasoningSteps.length > 0;
  const [reasoningExpanded, setReasoningExpanded] = React.useState(false);
  const hasReasoning = Boolean(progress.currentReasoningText);
  
  return (
    <div className={styles.thinking} role="status" aria-live="polite">
      <div className={styles.thinkingStatus}>
        {complete ? <Check size={13} aria-hidden="true" /> : failed ? <CircleAlert size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
        <span>{complete ? "Trener pisze odpowiedź" : failed ? "Analiza przerwana" : stageLabels[progress.stage]}</span>
      </div>
      {hasReasoning && (
        <details className={styles.reasoningBlock} open={reasoningExpanded} onToggle={(e) => setReasoningExpanded(e.currentTarget.open)}>
          <summary className={styles.reasoningSummary}>
            <Sparkles size={12} className={styles.reasoningIcon} />
            <span>Tok rozumowania</span>
          </summary>
          <div className={styles.reasoningContent}>
            <p>{progress.currentReasoningText}</p>
          </div>
        </details>
      )}
      {hasSteps && progress.reasoningSteps && (
        <div className={styles.reasoningLog}>
          {progress.reasoningSteps.map((step) => (
            <div key={step.id} className={`${styles.reasoningStep} ${styles[step.status]}`}>
              <div className={styles.stepIcon}>
                {step.status === "complete" ? (
                  <Check size={12} aria-hidden="true" />
                ) : step.status === "failed" ? (
                  <CircleAlert size={12} aria-hidden="true" />
                ) : (
                  <Minus size={12} aria-hidden="true" />
                )}
              </div>
              <div className={styles.stepContent}>
                {step.type === "tool" && step.toolName ? (
                  <div className={styles.toolStep}>
                    <span className={styles.stepLabel}>{getToolDescription(step.toolName)}</span>
                    {step.status === "ongoing" && <span className={styles.stepIndicator}>trwa</span>}
                    {step.status === "complete" && <span className={styles.stepIndicator}>✓</span>}
                  </div>
                ) : (
                  <div className={styles.reasoningText}>
                    <span className={styles.stepLabel}>Analiza</span>
                    {step.content && <p>{step.content}</p>}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {progress.currentReasoningText && !hasReasoning && (
        <div className={styles.liveReasoning}>
          <Sparkles size={12} className={styles.reasoningIcon} />
          <span>{progress.currentReasoningText}</span>
        </div>
      )}
    </div>
  );
}