import {
  Activity,
  ArrowUpRight,
  Link2,
  SlidersHorizontal,
  ShieldCheck,
  X,
} from "lucide-react";
import { auth } from "@/auth";
import { authStore } from "@/lib/auth-store";
import { aiCredentialStore } from "@/lib/ai-credential-store";
import { authSettings } from "@/lib/server-config";
import { activityProvider } from "@/backend/providers/policy";
import type { AIProvider } from "@/backend/ai/credentials";
import { historyStore } from "@/lib/history-store";
import { connectGarmin, connectStrava, disconnectGarmin, disconnectStrava, logout } from "../actions";
import { AIKeySettings } from "../ai-key-settings";
import { HistorySync, type HistoryStatus } from "../history-sync";
import { ModelPreferences } from "../model-preferences";
import { SubmitButton } from "../submit-button";
import { GarminImport } from "../garmin-import";
import { PushSettings } from "../push-settings";
import { readAthleteMemory } from "../api/chat/memory";
import { AIPrivacySettings } from "./ai-privacy-settings";
import { SettingsAccordion } from "./settings-accordion";
import { PhysiologySettings } from "./physiology-settings";
import type { AthletePhysiology } from "@/lib/athlete-zones";
import styles from "./settings.module.css";

export const dynamic = "force-dynamic";

type ConnectionSummary = Awaited<
  ReturnType<ReturnType<typeof authStore>["connection"]>
>;
type AIKeyStatus = Awaited<
  ReturnType<ReturnType<typeof aiCredentialStore>["status"]>
>;

const errors = new Map([
  ["permissions", "Nie przyznano dostepu do aktywnosci. Polacz konto ponownie."],
  ["configuration", "Logowanie jest chwilowo niedostepne."],
  ["ai-key", "Nie udalo sie zaktualizowac klucza AI. Sprobuj ponownie."],
  ["authentication", "Nie udalo sie zalogowac. Sprobuj ponownie."],
  ["integration-failed", "Błąd integracji. Spróbuj ponownie."],
  ["disconnect-failed", "Nie udało się odłączyć integracji. Spróbuj ponownie."],
]);

const successes = new Map([
  ["strava-connected", "Strava została pomyślnie podłączona."],
  ["garmin-connected", "Garmin został pomyślnie podłączony."],
  ["strava-disconnected", "Strava została odłączona."],
  ["garmin-disconnected", "Garmin został odłączony."],
]);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; key?: string; integration?: string }>;
}) {
  const settings = authSettings();
  const session = settings ? await auth() : null;
  const query = await searchParams;
  const error = typeof query.error === "string" ? query.error : undefined;
  const keyNotice = typeof query.key === "string" ? query.key : undefined;
  const integrationNotice = typeof query.integration === "string" ? query.integration : undefined;
  let connection: ConnectionSummary = null;
  let garminConnection: ConnectionSummary = null;
  let connectionError = false;
  let aiKeys: AIKeyStatus = [];
  let aiKeysError = false;

  if (session?.user.id) {
    try {
      const store = authStore();
      [connection, garminConnection] = await Promise.all([
        store.connection(session.user.id),
        store.connection(session.user.id, "garmin"),
      ]);
    } catch {
      connectionError = true;
    }
    try {
      aiKeys = await aiCredentialStore().status(session.user.id);
    } catch {
      aiKeysError = true;
    }
  }

  const selectedProvider = activityProvider({
    strava: connection,
    garmin: garminConnection,
  });
  const stravaConnected = Boolean(connection?.active);
  const garminConnected = Boolean(garminConnection?.active);
  let history: HistoryStatus = null;
  let historyError = false;

  if (stravaConnected && session?.user.id) {
    try {
      history = await historyStore().status(session.user.id);
    } catch {
      historyError = true;
    }
  }

  const providers = aiKeys
    .filter((key) => key.configured)
    .map((key) => key.provider) as AIProvider[];
  const configuredKeyCount = providers.length;
  let profile: Awaited<ReturnType<typeof readAthleteMemory>> | undefined;
  let profileError = false;
  let physiology: AthletePhysiology = {};
  let physiologyError = false;
  if (session?.user.id) {
    try { profile = await readAthleteMemory(session.user.id); }
    catch { profileError = true; }
    try { physiology = await authStore().physiology(session.user.id); }
    catch { physiologyError = true; }
  }

  return (
    <div className={`screen-content ${styles.settingsScreen}`}>
      <div className={`content ${styles.content}`}>
        <header className={styles.titleBar}>
          <h1>Ustawienia</h1>
        </header>

        {error && <p className="notice" role="alert">{errors.get(error) ?? errors.get("authentication")}</p>}
        {integrationNotice && !error && <p className="notice notice-success" role="status">{successes.get(integrationNotice) ?? "Integracja zmieniona."}</p>}
        {keyNotice && !error && !integrationNotice && (
          <p className="notice notice-success" role="status">
            {keyNotice === "saved" ? "Klucz AI zostal zapisany." : "Klucz AI zostal usuniety."}
          </p>
        )}

        <div className={styles.groups}>
          <SettingsAccordion
            id="integrations"
            title="Integracje i historia"
            status={`Garmin ${garminConnected ? "połączono" : "niepołączono"} · Strava ${stravaConnected ? "połączono" : "niepołączono"}`}
            icon="link"
            defaultOpen
          >
            <section className="settings-panel connection-panel">
              {connectionError && (
                <p className="notice" role="alert">Nie mozna odczytac statusu konta.</p>
              )}

              <article className={`provider-settings-card ${styles.providerCard}`}>
                <div className={styles.integrationRow}>
                  <div className={styles.integrationIdentity}>
                    <Activity size={26} className={styles.garminIcon} />
                    <div>
                      <h3>Garmin</h3>
                      <span className={garminConnected ? "status connected" : "status"}>
                        <span className="status-dot" />
                        {garminConnected ? "Polaczono" : "Nie polaczono"}
                      </span>
                    </div>
                  </div>
                  <div className={styles.inlineActions}>
                    <form action={connectGarmin} style={{ display: "inline" }}>
                      <SubmitButton
                        provider="garmin"
                        disabled={!settings?.garmin}
                        label={garminConnected ? "Ponow autoryzacje Garmin" : session ? "Polacz Garmin" : "Zaloguj przez Garmin"}
                      />
                    </form>
                    {garminConnected && session?.user.id && (
                      <form action={disconnectGarmin} style={{ display: "inline" }}>
                        <button
                          type="submit"
                          className={styles.disconnectButton}
                          title="Odłącz Garmin"
                        >
                          <X size={18} />
                        </button>
                      </form>
                    )}
                  </div>
                </div>
                {garminConnection && (
                  <dl className="connection-details">
                    <div><dt>Treningi</dt><dd>{selectedProvider === "garmin" ? "Aktywne" : "Zrodlo zapasowe"}</dd></div>
                    <div><dt>Aktywnosci</dt><dd>{garminConnection.scopes.includes("ACTIVITY_EXPORT") ? "Wlaczone" : "Brak zgody"}</dd></div>
                    <div><dt>Zdrowie</dt><dd>{garminConnection.scopes.includes("HEALTH_EXPORT") ? "Wlaczone" : "Brak zgody"}</dd></div>
                  </dl>
                )}
                {!settings?.garmin && <p className="unavailable">Polaczenie Garmin niedostepne.</p>}
              </article>

              <article className={`provider-settings-card ${styles.providerCard}`}>
                <div className={styles.integrationRow}>
                  <div className={styles.integrationIdentity}>
                    <img src="/strava.svg" width="28" height="28" alt="" />
                    <div>
                      <h3>Strava</h3>
                      <span className={stravaConnected ? "status connected" : "status"}>
                        <span className="status-dot" />
                        {stravaConnected ? "Polaczono" : "Nie polaczono"}
                      </span>
                    </div>
                  </div>
                  <div className={styles.inlineActions}>
                    <form action={connectStrava} style={{ display: "inline" }}>
                      <SubmitButton
                        disabled={!settings?.strava}
                        label={stravaConnected ? "Ponow autoryzacje" : session ? "Polacz Strave" : "Zaloguj przez Strave"}
                      />
                    </form>
                    {stravaConnected && session?.user.id && (
                      <form action={disconnectStrava} style={{ display: "inline" }}>
                        <button
                          type="submit"
                          className={styles.disconnectButton}
                          title="Odłącz Strava"
                        >
                          <X size={18} />
                        </button>
                      </form>
                    )}
                  </div>
                </div>
                {connection && (
                  <dl className="connection-details">
                    <div><dt>Zawodnik</dt><dd>{connection.name}</dd></div>
                    <div><dt>Aktywnosci</dt><dd>{connection.scopes.includes("activity:read_all") ? "Wszystkie" : "Publiczne i dla obserwujacych"}</dd></div>
                  </dl>
                )}
                {!settings?.strava && <p className="unavailable">Polaczenie Strava niedostepne.</p>}
                <div className="privacy-note">
                  <ShieldCheck size={20} />
                  <div>
                    <h3>Kontrola nad kontem</h3>
                    <a href="https://www.strava.com/settings/apps" target="_blank" rel="noreferrer">
                      Uprawnienia w Stravie <ArrowUpRight size={13} />
                    </a>
                  </div>
                </div>
              </article>

              {stravaConnected && (
                <HistorySync
                  status={history}
                  unavailable={historyError}
                  className={styles.historySync}
                />
              )}
            </section>
            <GarminImport enabled={Boolean(session?.user.id)} />
          </SettingsAccordion>

          <SettingsAccordion
            id="ai-engine"
            title="Silnik AI i klucze"
            status={configuredKeyCount ? `${configuredKeyCount} zapisane ${configuredKeyCount === 1 ? "poświadczenie" : "poświadczenia"}` : "Brak kluczy API"}
            icon="brain"
          >
            <ModelPreferences providers={providers} />
            {aiKeysError ? (
              <p className="notice" role="alert">Nie mozna odczytac statusu kluczy AI.</p>
            ) : session ? (
              <AIKeySettings keys={aiKeys} />
            ) : (
              <p className="settings-empty">Zaloguj sie, aby zarzadzac kluczami AI.</p>
            )}
          </SettingsAccordion>

          <SettingsAccordion
            id="physiology"
            title="Strefy Fizjologiczne & Progi"
            status={physiologyError ? "Odczyt niedostępny" : physiology.max_hr || physiology.lthr || physiology.ftp_watts || physiology.z2_hr_upper ? "Progi indywidualne" : "Nie skonfigurowano"}
            icon="sliders"
          >
            <PhysiologySettings initial={physiology} enabled={Boolean(session?.user.id)} unavailable={physiologyError} />
          </SettingsAccordion>

          <SettingsAccordion
            id="preferences"
            title="Preferencje i powiadomienia"
            status="Zdrowie · powiadomienia"
            icon="sliders"
          >
            <PushSettings enabled={Boolean(session?.user.id)} />
            <section className="profile-health-panel">
              <h2>Profil zawodnika i pamięć trenera</h2>
              {!session?.user.id ? <p>Zaloguj się, aby zobaczyć zapisane informacje.</p>
                : profileError ? <p role="alert">Nie można odczytać profilu zawodnika.</p>
                  : profile ? (
                    <>
                      {profile.primaryGoal && <p>Cel: {profile.primaryGoal}</p>}
                      {profile.injuries?.length ? <><h3>Urazy i zdrowie</h3><ul>{profile.injuries.map((injury) => <li key={injury}>{injury}</li>)}</ul></> : null}
                      {profile.equipment?.length ? <><h3>Sprzęt</h3><ul>{profile.equipment.map((equipment) => <li key={equipment}>{equipment}</li>)}</ul></> : null}
                      {profile.structuredMemory.injuriesAndHealth?.length ? (
                        <><h3>Urazy i zdrowie</h3><ul>{profile.structuredMemory.injuriesAndHealth.map((injury) => (
                          <li key={`${injury.description}-${injury.reportedAt}`}>{injury.description} — {injury.status}, zgłoszono {injury.reportedAt.slice(0, 10)}</li>
                        ))}</ul></>
                      ) : null}
                      {profile.structuredMemory.goalsAndEvents?.length ? (
                        <><h3>Cele i wydarzenia</h3><ul>{profile.structuredMemory.goalsAndEvents.map((goal) => (
                          <li key={`${goal.description}-${goal.targetDate ?? ""}`}>{goal.description}{goal.targetDate ? ` — ${goal.targetDate}` : ""}</li>
                        ))}</ul></>
                      ) : null}
                      {profile.structuredMemory.equipmentAndSetup?.length ? (
                        <><h3>Sprzęt i konfiguracja</h3><ul>{profile.structuredMemory.equipmentAndSetup.map((item) => (
                          <li key={`${item.type}-${item.description}`}>{item.type}: {item.description}</li>
                        ))}</ul></>
                      ) : null}
                      {profile.structuredMemory.trainingConstraints?.length ? (
                        <><h3>Ograniczenia treningowe</h3><ul>{profile.structuredMemory.trainingConstraints.map((item) => (
                          <li key={item.description}>{item.description}</li>
                        ))}</ul></>
                      ) : null}
                      {profile.structuredMemory.physiologicalAnchors?.length ? (
                        <><h3>Zakotwiczenia fizjologiczne</h3><ul>{profile.structuredMemory.physiologicalAnchors.map((item) => (
                          <li key={`${item.metric}-${item.value ?? ""}`}>{item.metric}{item.value !== undefined ? `: ${item.value}${item.unit ? ` ${item.unit}` : ""}` : ""}</li>
                        ))}</ul></>
                      ) : null}
                      {!profile.primaryGoal && !profile.injuries?.length && !profile.equipment?.length
                        && Object.values(profile.structuredMemory).every((entries) => !entries?.length)
                        ? <p>Brak zapisanych informacji o profilu zawodnika.</p> : null}
                    </>
                  ) : null}
            </section>
          </SettingsAccordion>

          <SettingsAccordion
            id="ai-privacy"
            title="Prywatność i anonimizacja AI"
            status="Zakres danych do modelu"
            icon="shield"
          >
            <AIPrivacySettings userId={session?.user.id ?? null} />
          </SettingsAccordion>
        </div>
        {session && (
          <form action={logout} className={styles.logoutFooter}>
            <SubmitButton logout label="Wyloguj" />
          </form>
        )}
      </div>
    </div>
  );
}