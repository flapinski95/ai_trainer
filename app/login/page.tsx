"use client";

import { FormEvent, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Mail, Lock } from "lucide-react";
import styles from "./login.module.css";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const error = searchParams.get("error");
  
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const handleCredentialsSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      if (mode === "signup") {
        if (password !== confirmPassword) {
          setMessage("Hasła nie zgadzają się.");
          setLoading(false);
          return;
        }

        const response = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, name }),
        });

        if (!response.ok) {
          const data = await response.json();
          setMessage(data.error || "Rejestracja nie powiodła się.");
          setLoading(false);
          return;
        }

        setMessage("Konto zostało utworzone. Logowanie...");
        setMode("login");
        setPassword("");
        setConfirmPassword("");
      }

      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (result?.ok) {
        router.push("/");
      } else {
        setMessage("Nieprawidłowy email lub hasło.");
      }
    } catch (err) {
      setMessage("Błąd. Spróbuj ponownie.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      await signIn("google", { redirectTo: "/" });
    } catch (err) {
      setMessage("Logowanie przez Google nie powiodło się.");
      console.error(err);
      setLoading(false);
    }
  };

  return (
    <div className={styles.loginContainer}>
      <div className={styles.card}>
        <div className={styles.header}>
          <h1>AI Trainer</h1>
          <p>Twój trener biegowy i rowerowy</p>
        </div>

        {error && (
          <div className={styles.errorAlert}>
            Błąd: {error === "access_denied" ? "Odmówiono dostępu" : "Logowanie nie powiodło się"}
          </div>
        )}

        {message && (
          <div className={mode === "signup" && message.includes("Konto") ? styles.successAlert : styles.errorAlert}>
            {message}
          </div>
        )}

        <div className={styles.tabsContainer}>
          <button
            type="button"
            className={`${styles.tab} ${mode === "login" ? styles.active : ""}`}
            onClick={() => {
              setMode("login");
              setMessage("");
            }}
          >
            Logowanie
          </button>
          <button
            type="button"
            className={`${styles.tab} ${mode === "signup" ? styles.active : ""}`}
            onClick={() => {
              setMode("signup");
              setMessage("");
            }}
          >
            Rejestracja
          </button>
        </div>

        <form onSubmit={handleCredentialsSubmit} className={styles.form}>
          <div className={styles.formGroup}>
            <label htmlFor="email">Email</label>
            <div className={styles.inputWrapper}>
              <Mail size={18} className={styles.inputIcon} />
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="twoj@email.com"
                required
                disabled={loading}
              />
            </div>
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="password">Hasło</label>
            <div className={styles.inputWrapper}>
              <Lock size={18} className={styles.inputIcon} />
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                disabled={loading}
              />
            </div>
          </div>

          {mode === "signup" && (
            <div className={styles.formGroup}>
              <label htmlFor="confirmPassword">Powtórz hasło</label>
              <div className={styles.inputWrapper}>
                <Lock size={18} className={styles.inputIcon} />
                <input
                  id="confirmPassword"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  disabled={loading}
                />
              </div>
            </div>
          )}

          {mode === "signup" && (
            <div className={styles.formGroup}>
              <label htmlFor="name">Imię</label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Twoje imię"
                disabled={loading}
              />
            </div>
          )}

          <button
            type="submit"
            className={styles.submitButton}
            disabled={loading}
          >
            {loading ? "Czekaj..." : mode === "login" ? "Zaloguj się" : "Utwórz konto"}
          </button>
        </form>

        <div className={styles.divider}>
          <span>lub</span>
        </div>

        <button
          type="button"
          className={styles.googleButton}
          onClick={handleGoogleSignIn}
          disabled={loading}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="1" />
            <circle cx="19" cy="12" r="1" />
            <circle cx="5" cy="12" r="1" />
          </svg>
          Zaloguj się przez Google
        </button>

        <p className={styles.disclaimer}>
          Rejestrując się, akceptujesz nasze{" "}
          <a href="/privacy">warunki prywatności</a>
        </p>
      </div>
    </div>
  );
}
