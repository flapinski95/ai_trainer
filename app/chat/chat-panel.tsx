"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { Archive, ArchiveRestore, ArrowUp, Brain, Check, ChevronDown, Copy, History, LoaderCircle, MessageCircle, Orbit, Plus, RotateCw, Sparkles } from "lucide-react";
import Link from "next/link";
import type { AIProvider } from "@/backend/ai/credentials";
import { chatModels, defaultChatModels } from "@/backend/ai/models";
import { readModelPreference, saveModelPreference } from "../ai-model-preferences";
import { readAIDataPreferences } from "@/lib/ai-data-preferences";
import { ThinkingStepper, type CoachMessage } from "./thinking-stepper";
import type { ChatContextView } from "@/backend/chat/context";
import { activityDate, activityHref } from "../activities/presentation";
import { CoachMarkdown } from "./coach-markdown";
import { entryPrompts } from "./entry-prompts";
import { Skeleton } from "@/components/loading-skeleton";
import styles from "./chat.module.css";

type ChatSession = { sessionId: string; title: string; updatedAt: string; archived?: boolean };
type ChatMessage = { messageId: string; role: "user" | "assistant"; content: string };

const providerNames: Record<AIProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
};

const providerIcons = { openai: Orbit, anthropic: Brain, google: Sparkles };

function chatErrorMessage(message: string) {
  const errors: Record<string, string> = {
    provider_key_missing: "Brak klucza dla wybranego dostawcy. Dodaj go w ustawieniach AI.",
    chat_message_save_failed: "Nie udało się zapisać odpowiedzi. Spróbuj ponownie.",
    chat_generation_empty: "Model zwrócił pustą odpowiedź. Ponów zapytanie lub wybierz inny model.",
    chat_generation_interrupted: "Odpowiedź modelu została przerwana. Ponów zapytanie lub wybierz inny model.",
    provider_rate_limited: "Dostawca AI zgłosił limit zapytań lub limit konta (429). Spróbuj później albo sprawdź limity klucza.",
    provider_auth_failed: "Dostawca AI odrzucił klucz (401). Zaktualizuj go w ustawieniach AI.",
    provider_access_denied: "Klucz nie ma dostępu do wybranego modelu (403). Sprawdź uprawnienia lub wybierz inny model.",
    provider_model_not_found: "Wybrany model nie istnieje lub nie jest dostępny dla tego klucza (404). Wybierz inny model.",
    provider_invalid_request: "Dostawca AI odrzucił żądanie (400). Sprawdź model i konfigurację klucza.",
    provider_timeout: "Upłynął czas oczekiwania na model. Spróbuj ponownie później.",
    provider_unavailable: "Dostawca jest chwilowo niedostępny (503). Spróbuj ponownie później.",
    authentication_required: "Sesja wygasła. Zaloguj się ponownie w profilu.",
    activity_not_found: "Trening z tej odprawy nie jest już dostępny.",
  };
  return Object.entries(errors).find(([code]) => message.toLowerCase().includes(code))?.[1]
    ?? "Nie udało się uzyskać odpowiedzi modelu. Spróbuj ponownie lub wybierz inny model.";
}

function regenerationErrorMessage(reason: string) {
  return `${reason} Poprzednia odpowiedź została zachowana.`;
}

function ModelSelector({ providers, provider, modelId, disabled, onChange }: {
  providers: AIProvider[];
  provider: AIProvider;
  modelId: string;
  disabled: boolean;
  onChange: (provider: AIProvider, modelId: string) => void;
}) {
  return (
    <div className={styles.modelList}>
      {providers.map((available) => {
        const Icon = providerIcons[available];
        return <fieldset key={available} className={styles.providerGroup} disabled={disabled}>
          <legend>{providerNames[available]}</legend>
          {chatModels[available].map((model) => {
            const selected = provider === available && modelId === model.id;
            return <label className={styles.modelOption} key={model.id}>
              <input className="sr-only" type="radio" name="coach-model" value={`${available}:${model.id}`}
                onClick={() => { if (selected) onChange(available, model.id); }}
                checked={selected} onChange={() => onChange(available, model.id)} />
              <span className={`${styles.modelCard} ${selected ? styles.selectedModel : ""}`}>
                <span className={styles.modelGlyph}><Icon size={19} strokeWidth={1.6} /></span>
                <span className={styles.modelCopy}><strong>{model.name}</strong><span>{model.description}</span></span>
                <span className={styles.modelCheck}>{selected && <Check size={14} strokeWidth={2.5} />}</span>
              </span>
            </label>;
          })}
        </fieldset>;
      })}
    </div>
  );
}

function toUIMessages(messages: ChatMessage[]): CoachMessage[] {
  return messages.map((message) => ({
    id: message.messageId,
    role: message.role,
    parts: [{ type: "text", text: message.content }],
  }));
}

export function ChatPanel({ providers, initialSessionId, initialContext, initialDraft, userId }: { providers: AIProvider[]; initialSessionId?: string; initialContext?: ChatContextView; initialDraft?: string; userId: string }) {
  const [context, setContext] = useState(initialContext);
  const [away, setAway] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [retry, setRetry] = useState<{ kind: "send"; content: string } | { kind: "regenerate"; id: string } | { kind: "history"; id?: string }>();
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [provider, setProvider] = useState<AIProvider>(providers[0] ?? "openai");
  const [modelId, setModelId] = useState<string>(defaultChatModels[providers[0] ?? "openai"]);
  const [draft, setDraft] = useState(initialSessionId ? "" : initialDraft ?? "");
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [drawer, setDrawer] = useState<"history" | "settings">("settings");
  const [historyView, setHistoryView] = useState<"active" | "archived">("active");
  const [pendingArchive, setPendingArchive] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState("");
  const [historyNotice, setHistoryNotice] = useState("");
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [failedAnswers, setFailedAnswers] = useState<Set<string>>(() => new Set());
  const regeneration = useRef<{ messageId: string; snapshot: CoachMessage[] } | null>(null);
  const lastChatError = useRef<string | null>(null);
  const drawerDialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const grabberStart = useRef<{ pointerId: number; y: number } | null>(null);
  const grabberDistance = useRef(0);
  const sessionMutation = useRef(0);
  const historyRequest = useRef(0);
  const messageList = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const followLatest = useRef(true);
  const requestOptions = useRef({ sessionId, provider, modelId, userId, context });
  requestOptions.current = { sessionId, provider, modelId, userId, context };
  const [transport] = useState(() => new DefaultChatTransport<CoachMessage>({
    api: "/api/chat",
    prepareSendMessagesRequest: ({ messages: outgoingMessages, trigger, messageId }) => ({
      body: {
        ...(requestOptions.current.sessionId ? { sessionId: requestOptions.current.sessionId } : {}),
        context: requestOptions.current.context,
        provider: requestOptions.current.provider,
        modelId: requestOptions.current.modelId,
        dataPreferences: readAIDataPreferences(requestOptions.current.userId),
        content: outgoingMessages.findLast((message) => message.role === "user")?.parts
          .filter((part) => part.type === "text").map((part) => part.text).join("") ?? "",
        ...(trigger === "regenerate-message" && messageId ? { regenerateMessageId: messageId } : {}),
      },
    }),
  }));
  const { messages, sendMessage: sendChatMessage, regenerate, clearError, setMessages, status } = useChat<CoachMessage>({
    transport,
    onError: (chatError) => {
      const reason = chatErrorMessage(chatError.message);
      lastChatError.current = reason;
      setError(regeneration.current ? regenerationErrorMessage(reason) : reason);
    },
    onFinish: ({ message, isAbort, isDisconnect, isError }) => {
      const pending = regeneration.current;
      const completed = !isAbort && !isDisconnect && !isError;
      if (completed) setRetry(undefined);
      setFailedAnswers((current) => {
        const next = new Set(current);
        if (!pending && !completed) next.add(message.id);
        else if (completed) next.delete(message.id);
        return next;
      });
      if (pending) {
        setMessages(completed ? pending.snapshot.map((saved) => saved.id === pending.messageId ? message : saved) : pending.snapshot);
        regeneration.current = null;
        if (!completed) setError(regenerationErrorMessage(lastChatError.current ?? "Nie udało się ponowić odpowiedzi."));
      }
      const version = sessionMutation.current;
      void fetch("/api/chat", { cache: "no-store" })
        .then((response) => { if (!response.ok) throw new Error("history_unavailable"); return response.json(); })
        .then((data: { sessions?: ChatSession[] }) => {
          if (version === sessionMutation.current) setSessions(data.sessions ?? []);
        })
        .catch(() => undefined);
    },
  });
  const sending = preparing || status === "submitted" || status === "streaming";
  const busy = sending || loading || pendingArchive !== null;

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => { setFeedback(null); setCopiedMessageId(null); }, 2200);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    const preference = readModelPreference(providers);
    setProvider(preference.provider);
    setModelId(preference.modelId);
  }, [providers]);

  useEffect(() => {
    const controller = new AbortController();
    const request = ++historyRequest.current;
    setLoading(true);
    void (async () => {
      try {
        const response = await fetch("/api/chat", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("history_unavailable");
        const data = await response.json() as { sessions?: ChatSession[] };
        if (request !== historyRequest.current) return;
        const saved = data.sessions ?? [];
        setSessions(saved);
        const selected = initialSessionId ? saved.find((item) => item.sessionId === initialSessionId)
          : initialContext || initialDraft ? undefined : saved.find((item) => !item.archived);
        setSessionId(selected?.sessionId ?? null);
        setMessages([]);
        if (!selected) {
          if (initialSessionId) setError("Nie można odnaleźć tej rozmowy.");
          return;
        }
        const historyResponse = await fetch(`/api/chat?sessionId=${encodeURIComponent(selected.sessionId)}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!historyResponse.ok) throw new Error("history_unavailable");
        const history = await historyResponse.json() as { messages?: ChatMessage[]; context?: ChatContextView };
        if (request === historyRequest.current) {
          setContext(history.context);
          if (history.context?.kind === "activity" && !history.messages?.length) setDraft(entryPrompts.workout);
          setMessages(toUIMessages(history.messages ?? []));
        }
      } catch {
        if (!controller.signal.aborted && request === historyRequest.current) {
          setError("Nie można wczytać historii rozmów.");
          setRetry({ kind: "history" });
        }
      } finally {
        if (!controller.signal.aborted && request === historyRequest.current) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [initialSessionId, initialContext, initialDraft, historyAttempt, setMessages]);

  useEffect(() => {
    const container = messageList.current;
    if (container && followLatest.current) container.scrollTop = container.scrollHeight;
  }, [messages, sending, loading]);

  useEffect(() => {
    const input = textarea.current;
    if (!input) return;
    function resize() {
      if (!input) return;
      input.style.height = "0px";
      input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
    }
    resize();
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth !== width) {
        width = input.clientWidth;
        resize();
      }
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [draft]);

  useEffect(() => {
    const root = panel.current?.closest<HTMLElement>(".workspace");
    const viewport = window.visualViewport;
    if (!root || !viewport) return;
    const narrow = window.matchMedia("(max-width: 800px)");
    function resize() {
      if (!root || !viewport) return;
      const keyboard = narrow.matches && Math.abs(viewport.scale - 1) < 0.01
        && window.innerHeight - viewport.height > 100;
      root.toggleAttribute("data-chat-keyboard", keyboard);
      if (keyboard) {
        root.style.setProperty("--chat-viewport-height", `${viewport.height}px`);
        root.style.setProperty("--chat-viewport-top", `${viewport.offsetTop}px`);
      }
    }
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    resize();
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      root.removeAttribute("data-chat-keyboard");
      root.style.removeProperty("--chat-viewport-height");
      root.style.removeProperty("--chat-viewport-top");
    };
  }, []);

  useEffect(() => {
    const form = composer.current;
    if (!form) return;
    const observer = new ResizeObserver(() => {
      const container = messageList.current;
      if (container && followLatest.current) container.scrollTop = container.scrollHeight;
    });
    observer.observe(form);
    return () => observer.disconnect();
  }, [providers.length]);

  async function selectSession(nextSessionId: string) {
    if (busy || nextSessionId === sessionId) return;
    const request = ++historyRequest.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/chat?sessionId=${encodeURIComponent(nextSessionId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("history_unavailable");
      const data = await response.json() as { messages?: ChatMessage[]; context?: ChatContextView };
      if (request !== historyRequest.current) return;
      followLatest.current = true;
      setContext(data.context);
      setDraft("");
      setRetry(undefined);
      setAway(false);
      setSessionId(nextSessionId);
      setMessages(toUIMessages(data.messages ?? []));
    } catch {
      if (request === historyRequest.current) {
        setError("Nie można wczytać tej rozmowy.");
        setRetry({ kind: "history", id: nextSessionId });
      }
    } finally {
      if (request === historyRequest.current) setLoading(false);
    }
  }

  async function submitContent(content: string) {
    if (!content || busy || providers.length === 0) return;
    setDraft("");
    setError("");
    setRetry({ kind: "send", content });
    setAway(false);
    clearError();
    lastChatError.current = null;
    setPreparing(true);
    followLatest.current = true;
    let activeSessionId = sessionId;
    try {
      if (!activeSessionId) {
        const response = await fetch("/api/chat/sessions", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: content.slice(0, 120), context }),
        });
        if (!response.ok) throw new Error("chat_session_create_failed");
        const created = await response.json() as ChatSession;
        activeSessionId = created.sessionId;
        setSessionId(created.sessionId);
        setSessions((current) => [created, ...current.filter((saved) => saved.sessionId !== created.sessionId)]);
      }

      requestOptions.current = { ...requestOptions.current, sessionId: activeSessionId, provider, modelId };
      setPreparing(false);
      await sendChatMessage({ text: content });
    } catch {
      setError("Nie udało się rozpocząć rozmowy. Spróbuj ponownie.");
      setDraft(content);
    } finally {
      setPreparing(false);
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitContent(draft.trim());
  }

  const lastMessage = messages.at(-1);
  const hasActiveAssistant = status === "streaming" && lastMessage?.role === "assistant";

  async function copyAnswer(messageId: string, text: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(messageId);
      setFeedback({ text: "Skopiowano odpowiedź", error: false });
    } catch {
      setCopiedMessageId(null);
      setFeedback({ text: "Nie udało się skopiować odpowiedzi. Sprawdź uprawnienia schowka.", error: true });
    }
  }

  async function regenerateAnswer(messageId: string) {
    if (busy || !sessionId || regeneration.current || !providers.length) return;
    const index = messages.findIndex((message) => message.id === messageId && message.role === "assistant");
    const prompt = messages.slice(0, index).findLast((message) => message.role === "user");
    if (index < 0 || !prompt) {
      setError("Nie można odnaleźć pytania do tej odpowiedzi.");
      return;
    }
    const snapshot = [...messages];
    setRetry({ kind: "regenerate", id: messageId });
    regeneration.current = { messageId, snapshot };
    requestOptions.current = { ...requestOptions.current, sessionId, provider, modelId };
    setError("");
    lastChatError.current = null;
    clearError();
    followLatest.current = true;
    try {
      await regenerate({ messageId });
    } catch (retryError) {
      setMessages(snapshot);
      regeneration.current = null;
      setError(regenerationErrorMessage(lastChatError.current ?? chatErrorMessage(retryError instanceof Error ? retryError.message : "")));
    }
  }

  function openDrawer(nextDrawer: "history" | "settings") {
    setDrawer(nextDrawer);
    setArchiveError("");
    setHistoryNotice("");
    drawerDialog.current?.style.setProperty("--sheet-offset", "0px");
    drawerDialog.current?.showModal();
  }

  function startNewConversation() {
    if (busy) return;
    setContext(undefined);
    setRetry(undefined);
    setAway(false);
    setSessionId(null);
    setMessages([]);
    setError("");
    setDraft("");
    followLatest.current = true;
    drawerDialog.current?.close();
  }

  async function changeArchived(saved: ChatSession) {
    if (busy) return;
    const archived = !saved.archived;
    sessionMutation.current += 1;
    setPendingArchive(saved.sessionId);
    setArchiveError("");
    setHistoryNotice("");
    try {
      const response = await fetch("/api/chat/sessions", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId: saved.sessionId, archived }),
      });
      if (!response.ok) throw new Error("archive_failed");
      setSessions((current) => current.map((item) => item.sessionId === saved.sessionId ? { ...item, archived } : item));
      if (archived && sessionId === saved.sessionId) {
        setSessionId(null);
        setContext(undefined);
        setRetry(undefined);
        setError("");
        setMessages([]);
        setDraft("");
        followLatest.current = true;
      }
      setHistoryNotice(archived ? "Rozmowa przeniesiona do archiwum." : "Rozmowa przywrócona.");
    } catch {
      setArchiveError("Nie udało się zapisać zmiany. Spróbuj ponownie.");
    } finally {
      setPendingArchive(null);
    }
  }

  const modelName = chatModels[provider].find((model) => model.id === modelId)?.name ?? "Wybierz model";
  const activeSession = sessions.find((saved) => saved.sessionId === sessionId);
  const contextDate = context?.kind === "activity" ? context.startedAt : context?.date;
  const contextLink = context?.kind === "activity"
    ? context.provider ? activityHref({ id: context.id, provider: context.provider }) : `/activities/${encodeURIComponent(context.id)}`
    : "/#recovery";
  const suggestions = context?.kind === "activity" ? [
    ["Oceń dryf tętna i splity", entryPrompts.drift],
    ["Porównaj z ostatnimi 14 dniami", "Porównaj ten trening z podobnymi jednostkami z ostatnich 14 dni."],
    ["Co zaplanować na jutro?", entryPrompts.next],
  ] : [
    ["Oceń regenerację", entryPrompts.recovery],
    ["Podsumuj ostatnie 14 dni", "Co wynika z moich treningów z ostatnich 14 dni?"],
    ["Co zaplanować na jutro?", "Co zaplanować na jutro, biorąc pod uwagę ostatnie treningi i regenerację?"],
  ];
  const visibleSessions = sessions.filter((saved) => Boolean(saved.archived) === (historyView === "archived"));

  return (
    <section ref={panel} className={styles.panel} aria-label="Rozmowa z trenerem AI">
      <header className={styles.pageHeader}>
        <h1>Odprawa</h1>
        <button className={styles.headerControl} type="button" aria-label={`Historia rozmów: ${activeSession?.title ?? "Nowa rozmowa"}`} title={activeSession?.title}
          aria-haspopup="dialog" onClick={() => openDrawer("history")}><History size={16} aria-hidden="true" /><span>{activeSession?.title ?? "Rozmowy"}</span></button>
        <button className={styles.headerControl} type="button" aria-label={providers.length ? `Wybierz model: ${providerNames[provider]}, ${modelName}` : "Skonfiguruj klucz AI"}
          aria-haspopup="dialog" onClick={() => openDrawer("settings")}>
          <span>{providers.length ? <><small>{providerNames[provider]}</small>{modelName}</> : "Klucz AI"}</span><ChevronDown size={12} aria-hidden="true" />
        </button>
          <button className={styles.iconButton} type="button" aria-label="Nowa rozmowa" title="Nowa rozmowa"
          disabled={busy} onClick={startNewConversation}><Plus size={21} strokeWidth={1.6} /></button>
      </header>
      {context && <aside className={styles.context} aria-label="Kontekst rozmowy">
        <div>
          <p className={styles.kicker}>{context.kind === "activity" ? "Analiza treningu" : "Regeneracja"}</p>
          <p className={styles.contextTitle}>{context.kind === "activity" ? context.title ?? "Trening" : "Poranny briefing"}</p>
          <p className={styles.contextMeta}>{context.kind === "recovery" || context.provider === "garmin" ? "Garmin" : context.provider === "strava" ? "Strava" : "Źródło niedostępne"}
            {contextDate && Number.isFinite(Date.parse(contextDate)) && <> · <time dateTime={contextDate}>{context.kind === "activity" ? activityDate.format(new Date(contextDate)) : contextDate}</time></>}
          </p>
        </div>
        <div className={styles.contextActions}>
          <Link href={contextLink}>{context.kind === "activity" ? "Raport" : "Briefing"}</Link>
          <button type="button" disabled={busy} onClick={startNewConversation} aria-label="Odepnij kontekst i zacznij nową rozmowę">Odepnij</button>
        </div>
      </aside>}
      <dialog ref={drawerDialog} className={styles.drawer} aria-labelledby="chat-drawer-title"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            event.currentTarget.close();
          }
        }}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className={styles.drawerContent}>
          <button className={styles.grabber} type="button" aria-label="Zamknij panel" title="Zamknij panel"
            onPointerDown={(event) => {
              grabberStart.current = { pointerId: event.pointerId, y: event.clientY };
              grabberDistance.current = 0;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (grabberStart.current?.pointerId !== event.pointerId) return;
              grabberDistance.current = Math.max(0, event.clientY - grabberStart.current.y);
              drawerDialog.current?.style.setProperty("--sheet-offset", `${grabberDistance.current}px`);
            }}
            onPointerUp={() => {
              if (grabberDistance.current > 80) drawerDialog.current?.close();
              drawerDialog.current?.style.setProperty("--sheet-offset", "0px");
              grabberStart.current = null;
            }}
            onPointerCancel={() => {
              grabberStart.current = null;
              grabberDistance.current = 0;
              drawerDialog.current?.style.setProperty("--sheet-offset", "0px");
            }}
            onClick={(event) => {
              if (event.detail === 0 || grabberDistance.current < 8) drawerDialog.current?.close();
            }}><span /></button>
          <div className={styles.drawerHeading}><h2 id="chat-drawer-title">{drawer === "history" ? "Rozmowy" : "Wybierz model"}</h2></div>
          {drawer === "history" && <div className={styles.historyTabs} role="group" aria-label="Widok rozmów">
            <button type="button" aria-pressed={historyView === "active"} onClick={() => setHistoryView("active")}>Aktywne</button>
            <button type="button" aria-pressed={historyView === "archived"} onClick={() => setHistoryView("archived")}><Archive size={13} />Archiwum</button>
          </div>}
          <div className={styles.sheetBody}>
            {drawer === "settings" ? providers.length > 0 ? <ModelSelector providers={providers} provider={provider}
              modelId={modelId} disabled={busy} onChange={(nextProvider, nextModel) => {
                setProvider(nextProvider); setModelId(nextModel); saveModelPreference(nextProvider, nextModel);
                drawerDialog.current?.close();
              }} /> : <p className={styles.drawerEmpty}>Dodaj klucz w <a href="/settings#ai-keys">ustawieniach AI</a>.</p>
              : <>
                {archiveError && <p className={styles.sheetError} role="alert">{archiveError}</p>}
                {historyNotice && <p className={styles.historyNotice} role="status">{historyNotice}</p>}
                <div className={styles.sessionList} role="navigation" aria-label="Rozmowy">
                  {visibleSessions.map((saved) => <div key={saved.sessionId}
                    className={`${styles.sessionRow} ${saved.sessionId === sessionId ? styles.activeSession : ""}`}>
                    <button className={styles.session} type="button" aria-current={saved.sessionId === sessionId ? "page" : undefined}
                      title={saved.title} disabled={busy} onClick={() => {
                        drawerDialog.current?.close();
                        void selectSession(saved.sessionId);
                      }}><MessageCircle size={16} strokeWidth={1.5} /><span>{saved.title}</span></button>
                    <button className={styles.archiveAction} type="button" disabled={busy}
                      aria-label={`${saved.archived ? "Przywróć" : "Archiwizuj"} rozmowę: ${saved.title}`}
                      title={saved.archived ? "Przywróć rozmowę" : "Archiwizuj rozmowę"} onClick={() => void changeArchived(saved)}>
                      {pendingArchive === saved.sessionId ? <LoaderCircle size={16} className="pending-icon" />
                        : saved.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                    </button>
                  </div>)}
                  {visibleSessions.length === 0 && <p className={styles.drawerEmpty}>{loading ? "Wczytywanie rozmów..."
                    : historyView === "archived" ? "Archiwum jest puste." : "Brak aktywnych rozmów."}</p>}
                </div>
              </>}
          </div>
        </div>
      </dialog>
      {feedback && <div className={styles.feedback} role={feedback.error ? "alert" : "status"} aria-live="polite"
        data-error={feedback.error}>{feedback.text}</div>}
      {providers.length === 0 && messages.length === 0 ? <div className={styles.empty}>
        <MessageCircle size={28} /><h2>Twój trener czeka</h2>
        <p>Dodaj klucz dostawcy w <a href="/settings#ai-keys">ustawieniach AI</a>, aby rozpocząć rozmowę.</p>
      </div> : <>
        <div ref={messageList} className={styles.messages} role="log"
          aria-label="Wiadomości" aria-live="polite" aria-relevant="additions text" aria-busy={loading}
          onScroll={(event) => {
            const container = event.currentTarget;
            followLatest.current = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
            setAway(!followLatest.current);
          }}>
          {loading && <div className={styles.empty} role="status" aria-label="Wczytywanie rozmowy"><Skeleton width="w-1/2" /><Skeleton width="w-3/4" /><Skeleton width="w-2/3" /></div>}
          {!loading && messages.length === 0 && !sending && <div className={styles.empty}>
            <p className={styles.kicker}>Trener AI</p><h2>{context ? "Zacznijmy od danych" : "O czym chcesz porozmawiać?"}</h2><p>Wybierz pytanie lub napisz własne.</p>
          </div>}
          {!loading && messages.map((message) => {
            const text = message.parts.filter((part) => part.type === "text").map((part) => part.text).join("");
            const progress = message.parts.find((part) => part.type === "data-thinking");
            const active = hasActiveAssistant && message.id === lastMessage?.id;
            if (!text && !active) return null;
            return <article key={message.id} className={`${styles.message} ${message.role === "user" ? styles.user : styles.assistant}`}
              aria-label={message.role === "user" ? "Wiadomość użytkownika" : "Odpowiedź trenera"}>
              <p className={styles.kicker}>{message.role === "user" ? "Zawodnik" : "Trener"}</p>
              {message.role === "assistant" && active && <ThinkingStepper progress={progress?.data ?? { stage: "telemetry" }}
                complete={Boolean(text)} />}
              {text && (message.role === "assistant" ? <CoachMarkdown text={text} /> : <p className={styles.userText}>{text}</p>)}
              {message.role === "assistant" && text && !active && !failedAnswers.has(message.id) && (
                <div className={styles.messageActions} role="group" aria-label="Akcje odpowiedzi">
                  <button type="button" aria-label={copiedMessageId === message.id ? "Skopiowano odpowiedź" : "Kopiuj odpowiedź"}
                    title={copiedMessageId === message.id ? "Skopiowano odpowiedź" : "Kopiuj odpowiedź"}
                    onClick={() => void copyAnswer(message.id, text)}>
                    {copiedMessageId === message.id ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                  <button type="button" aria-label="Ponów odpowiedź" title="Ponów odpowiedź" disabled={busy || !sessionId || providers.length === 0}
                    onClick={() => void regenerateAnswer(message.id)}><RotateCw size={16} /></button>
                </div>
              )}
            </article>;
          })}
          {sending && !hasActiveAssistant && <article className={`${styles.message} ${styles.assistant}`} aria-label="Odpowiedź trenera">
            <ThinkingStepper progress={{ stage: "telemetry" }} />
          </article>}
        </div>
        {away && <button type="button" className={styles.jump} onClick={() => {
          const element = messageList.current;
          followLatest.current = true;
          setAway(false);
          element?.scrollTo({ top: element.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        }}>Do najnowszej wiadomości ↓</button>}
        {providers.length > 0 ? <form ref={composer} className={styles.composer} onSubmit={sendMessage}>
          {error && <div className={styles.error}>
            <p role="alert">{error}</p>
            {retry && <button type="button" disabled={busy} onClick={() => {
              if (retry.kind === "regenerate") void regenerateAnswer(retry.id);
              else if (retry.kind === "history") {
                if (retry.id) void selectSession(retry.id);
                else { setRetry(undefined); setError(""); setHistoryAttempt((attempt) => attempt + 1); }
              } else {
                setDraft(retry.content);
                setError("");
                setRetry(undefined);
                textarea.current?.focus();
              }
            }}>{retry.kind === "send" ? "Przywróć pytanie do ponowienia" : "Ponów"}</button>}
            <Link href="/settings#ai-keys">Ustawienia AI</Link>
          </div>}
          {(!draft.trim() || messages.length === 0) && !sending && <div className={styles.suggestions} aria-label="Szybkie pytania" data-swipe-ignore>
            {suggestions.map(([label, prompt]) => <button key={label} type="button" disabled={busy} onClick={() => {
              setDraft(prompt ?? "");
              textarea.current?.focus();
            }}>{label}</button>)}
          </div>}
          <div className={styles.inputRow}>
          <label className="sr-only" htmlFor="coach-message">Wiadomość do trenera</label>
          <textarea ref={textarea} id="coach-message" value={draft}
            onChange={(event) => setDraft(event.target.value)} placeholder="Zapytaj o trening lub regenerację..."
            maxLength={4000} rows={1} readOnly={busy} aria-disabled={busy}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault(); event.currentTarget.form?.requestSubmit();
              }
            }} />
          <button className={styles.send} type="submit" aria-label="Wyślij wiadomość" title="Wyślij wiadomość"
            disabled={busy || !draft.trim()}>
            {sending ? <LoaderCircle className="pending-icon" size={19} /> : <ArrowUp size={20} />}
          </button>
          </div>
        </form> : <p className={styles.composer}>Aby odpowiedzieć, dodaj klucz w <Link className="underline" href="/settings#ai-keys">ustawieniach AI</Link>.</p>}
      </>}
    </section>
  );
}