import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { authSettings } from "@/lib/server-config";
import { ActivitiesView } from "./activities-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI Trainer | Aktywności" };

export default async function ActivitiesPage() {
  const session = authSettings() ? await auth() : null;

  return (
      <div className="screen-content min-w-0 overflow-y-auto bg-[var(--background)] px-5 py-5 sm:px-8 sm:py-8 lg:px-10">
        {session?.user.id ? <ActivitiesView key={session.user.id} /> : (
          <section className="mx-auto max-w-5xl py-6 text-[var(--ink)]">
            <Link href="/" className="mb-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4">Wróć do dziennika</Link>
            <h1 className="text-3xl sm:text-5xl">Aktywności</h1>
            <p className="mt-3 text-[var(--muted)]">Zaloguj się, aby zobaczyć historię treningów.</p>
            <Link href="/settings" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-[var(--accent-ink)] underline underline-offset-4">Przejdź do profilu</Link>
          </section>
        )}
      </div>
  );
}