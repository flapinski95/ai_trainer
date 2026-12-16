---
name: heritage-athletic-ui
description: 'Przeprowadza kompleksowy redesign i buduje widoki UI/UX dla ai_trainer w estetyce Ivy League / Heritage Athletic (inspirowanej MAAP, Rapha, Tracksmith i editorial telemetry). Używaj przy pełnym overhaul frontendu, przebudowie widoków treningowych, czatu, dashboardu i komponentów PWA.'
---

# Heritage Athletic & Editorial Telemetry Design System

## 1. Anti-AI-Slop (Bezwzględne zakazy)
- **Zero generycznych kart KPI:** Nie twórz rzędów identycznych białych pudełek z kolorową ikonką w kółku w lewym górnym rogu.
- **Zero neonów i gradientów SaaS:** Zakaz `bg-gradient-to-*`, rozmytych blasków (`blur-3xl`), cukierkowych badge'y i przypadkowych cieni (`shadow-md`, `shadow-lg`). Hierarchię buduj wyłącznie kontrastem tła, cienką linią (`1px solid`), typografią i światłem (whitespace).
- **Zero centrowania wszystkiego:** Teksty, metryki i nagłówki wyrównuj do lewej z zachowaniem rygorystycznej siatki (grid alignment).
- **Liczby jako typografia ekspercka:** Każdą wartość liczbową (tempo, waty, tętno, HRV, czas) renderuj z klasą `tabular-nums`, z wyraźnym rozdzieleniem wartości od jednostki (`text-xs uppercase tracking-wider text-muted`).

## 2. Paleta i materiały (Light & Dark)
- **Light Mode (Paper & Ink):** Tło główne `#FDFBF7` (ciepły papier), powierzchnie kart `#FFFFFF`, subtelne linie podziału `#EFECE6`, główny tekst `#1C1917`, akcent `#7A1A28` (głęboki burgund — używany oszczędnie wyłącznie dla kluczowych akcji, aktywnego stanu i linii trendu).
- **Dark Mode (Carbon & Cream):** Tło główne `#121110`, powierzchnie `#1E1C1A`, linie `#2E2B28`, tekst `#F4F1EA`, akcent `#9E2A3B`.
- **Strefy intensywności:** Nie używaj jaskrawych kolorów podstawowych (red/green/blue). Stosuj stonowaną, zdesaturowaną skalę tonalną lub stopniowanie krycia głównego akcentu.

## 3. Zasada typografii 90/10
- **10% Editorial Serif (`Newsreader` / `Fraunces`):** Wyłącznie nazwa aplikacji, główne tytuły widoków (`h1`) oraz kluczowe podsumowania diagnostyczne. Nigdy na przyciskach, etykietach ani w tabelach.
- **90% Technical Sans (`Inter` / `Geist`):** Cała telemetria, czat trenera, etykiety osi, nawigacja i formularze.

## 4. Architektura PWA & Mobile-First (`100dvh`)
- Projektuj pod obsługę jedną ręką na telefonie: główna nawigacja i pole wpisywania w czacie przyklejone do dolnej krawędzi z `pb-[env(safe-area-inset-bottom)]`.
- Wykresy i tabele porównawcze muszą być responsywne bez ucinania etykiet; tabele owijaj w kontener z płynnym przewijaniem poziomym i przyklejoną pierwszą kolumną.
