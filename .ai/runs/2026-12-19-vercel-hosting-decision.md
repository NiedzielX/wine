---
started: 2026-12-19 14:21
ended: 2026-12-19 16:26
agent: Claude Code
spec: .ai/specs/2026-11-15-vercel-hosting.md
outcome: success
related: [.ai/runs/2026-11-15-vercel-hosting-spec.md]
---

# Zapis decyzji „hosting = Vercel” i uzgodnienie draftu specyfikacji Vercela ze stanem `main`

## Zadanie
Właściciel na pytanie „VM czy Vercel?” odpowiedział 2026-12-19: „vercel”. Zapisać decyzję (zastępuje D10), uzgodnić draft `.ai/specs/2026-11-15-vercel-hosting.md` z tym, co już działa (projekt Vercela, Supabase, workflow `Demo database`), oznaczyć spełnione i pozostałe wymagania, rozbić resztę na fazy, przeprowadzić niezależny przegląd. Tylko dokumentacja i specyfikacja, bez kodu; status zostaje `draft`.

## Przebieg
- Przeczytane: spec, `DEPLOYMENT.md` (§1, §5, §6, §9, §14–§17.2), `OPERATIONS.md`, `RELEASING.md` (§1, §7), `demo-database.yml`, `packages/db/src/config.ts`, `server/startup.ts`, `server/health.ts`, `server/client-key.ts`, `next.config.ts`, model zagrożeń (TB2, D1, D4, T-37), E21 „Realizacja”. Plików `.env` nie czytano; panelu Vercela i Supabase nie dotykano (R1): stan panelu to relacja właściciela, oznaczona do potwierdzenia w fazie A.
- Dowody zebrane: job `image` zielony na `main` (przebieg CI 50478701465, `ebf066a`), limiter E21 F3 w kodzie, brak HSTS i `no-store` dla `/api/v1/*` w `next.config.ts`, `DB_POOL_MIN` domyślnie 2, `health` bez kontroli migracji, brak flagi QR. Zachowanie `X-Forwarded-For` na Vercelu: wyciąg z wyszukiwarki dokumentacji Vercela (tylko dokumentacja, bez konta). `curl` na `wine-nhlf.vercel.app` zablokowany przez sieć sesji: sprawdzenia nagłówków przeniesione do fazy A.
- Spec: sekcja „Decyzja właściciela”, tabela „Stan na `main`”, przy każdym R stan i faza, Supabase zamiast Neona (fakty niepotwierdzone oznaczone), nowe R21 (weryfikacja certyfikatu bazy) i R22 (polecenia operatora), fazy A–D, tabela „Co musi być gotowe kiedy”, pytania Q13–Q16, `review_independence: different-session`, sekcja „Przegląd niezależny”. Status zostaje `draft`.
- Przegląd niezależny: brak narzędzia pod-agentów w tej sesji, więc osobna, świeża sesja `claude -p` tylko z narzędziami odczytu (Read, Grep, Glob), bez kontekstu autora. 15 uwag (2 blockery), wszystkie przyjęte; kilka dowodów sprawdzonych ręcznie (`DEPLOYMENT.md` §7, `scripts/smoke.mjs`, `server/usage-events.ts`, `next.config.ts`).
- Brief: D10 `superseded by D26`, nowy wiersz D26 (2026-12-19), Q08 odsyła do D26. Plan ukończenia produktu: Q3 przekreślone z datą. `docs/PROCESS.md` (§2.2, tabela decyzji, oczekujące decyzje) i playbook §8.3: jedno zdanie o decyzji, bo pisały „kierunek, nie decyzja”.

## Weryfikacja
- `npm run check:context`: 0 błędów, 27 ostrzeżeń (wszystkie dotyczą innych, starszych specyfikacji); spec 40 853 B, poniżej progu ostrzeżenia 40 960 B.
- `npm run secrets:scan`: 23 dopasowania, wszystkie z allowlisty.
- Bez zmian kodu, więc bez `lint`/`test`/`build`.

## Wynik
Decyzja zapisana, spec gotowy do decyzji właściciela (status `draft`). Do zrobienia: odpowiedzi na Q13–Q16 (i potwierdzenie Q1, Q2), faza A (lista kontrolna w panelu), potem faza B (dokumenty) i fazy C–D przed pierwszym najemcą.

## Lekcje
Brak.
