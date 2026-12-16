import { auth } from "@/auth";
import Link from "next/link";
import { z } from "zod";
import type { AIProvider } from "@/backend/ai/credentials";
import { aiCredentialStore } from "@/lib/ai-credential-store";
import { authSettings } from "@/lib/server-config";
import { describeChatContext } from "@/lib/chat-context-view";
import type { ChatContext } from "@/backend/chat/context";
import { ChatPanel } from "./chat-panel";
import { entryPrompts } from "./entry-prompts";
import styles from "./chat.module.css";

export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ sessionId?: string; activityId?: string; entry?: string; activityProvider?: string; date?: string }> }) {
  const query = await searchParams;
  const requestedSession = z.string().uuid().safeParse(query.sessionId);
  const requestedActivity = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).safeParse(query.activityId);
  const entry = z.enum(["workout", "drift", "segments", "next", "recovery"]).safeParse(query.entry);
  const activityId = requestedActivity.success ? requestedActivity.data : undefined;
  const activityProvider = activityId && (query.activityProvider === "strava" || query.activityProvider === "garmin") ? query.activityProvider : undefined;
  const initialDraft = entry.success && (entry.data === "recovery" ? !activityId : activityId)
    ? entryPrompts[entry.data] : activityId ? entryPrompts.workout : undefined;
  const session = authSettings() ? await auth() : null;
  const context: ChatContext | undefined = requestedSession.success ? undefined : activityId
    ? { kind: "activity", id: activityId, provider: activityProvider }
    : entry.data === "recovery" ? { kind: "recovery", date: z.string().date().safeParse(query.date).data } : undefined;
  const initialContext = session?.user.id && context ? await describeChatContext(session.user.id, context) : undefined;
  let providers: AIProvider[] = [];
  let keysError = false;

  if (session?.user.id) {
    try {
      const keys = await aiCredentialStore().status(session.user.id);
      providers = keys.filter((key) => key.configured).map((key) => key.provider);
    } catch {
      keysError = true;
    }
  }

  return (
    <>
      <div className={`screen-content ${styles.screen}`}>
        {session ? (
          <>
            {keysError && (
              <p className="notice" role="alert">
                Nie mozna odczytac statusu kluczy AI.
              </p>
            )}
            <ChatPanel key={JSON.stringify([session.user.id, requestedSession.data, context, initialDraft])} userId={session.user.id} providers={providers} initialSessionId={requestedSession.data} initialContext={initialContext} initialDraft={initialDraft} />
          </>
        ) : (
          <>
            <header className={styles.pageHeader}><h1>Odprawa</h1></header>
            <section className={styles.empty}>
              <h2>Rozmowa z trenerem</h2>
              <p>Zaloguj się w <Link href="/settings">profilu</Link>, aby otworzyć odprawę.</p>
            </section>
          </>
        )}
      </div>
    </>
  );
}