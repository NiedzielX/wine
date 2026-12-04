---
started: 2026-12-04 18:20
ended: 2026-12-04 19:04
agent: Claude Code
spec: .ai/specs/2026-12-04-il-padrino-tenant.md
outcome: partial
related: [.ai/runs/2026-12-04-il-padrino-spec.md, .ai/runs/2026-12-04-audit-cross-spawn.md]
---

# PR1 Il Padrino: motyw strony gościa, znak BeyondWine, tryb demo

## Zadanie
Właściciel zatwierdził specyfikację (`approved` ustawione przez niego na gałęzi PR #222) i kazał startować. Zakres tego przebiegu: punkt 1 projektu (kod). Punkty 2–3 (restauracja i konto na produkcji, import, publikacja) wymagają `DATABASE_URL` produkcji i panelu: robi je właściciel.

## Przebieg
- Scalono #223 (wyjątek audytu `cross-spawn`) i #222 (specyfikacja) na wyraźne polecenie właściciela.
- `core`: `validators/restaurants/theme.schema.ts` (listy kolorów, krojów, `restaurantThemeSchema` strictObject, `demoSince`), `services/restaurants/theme.ts` (`contrastRatio`, `themeCssVars`, `themeColor`), `RestaurantSettings.theme`, `RestaurantService.guestTheme`; przypadek w `repositoryContract` (motyw w `settings` wraca w całości, usunięcie działa).
- `db`: `scripts/restaurant-theme.ts` (logika: `parseInput`/`run`), `scripts/set-restaurant-theme.ts` (wejście), `npm run restaurant:theme` w obu `package.json`. Bez migracji: pole `settings` już jest jsonb.
- `app`: nowy `(guest)/r/[slug]/layout.tsx` (zmienne CSS i `data-theme-heading` na kontenerze, `generateViewport`, `generateMetadata` z `noindex` w trybie demo, stopka z `t.common.brand`); reguła kursywy i import `wght-italic` w `guest.css`; znak w `AdminShell`; `brand` w `en.ts`/`pl.ts`.
- Ślepa uliczka: pierwsza asercja e2e „brak `data-theme-heading`” padła, bo produkcyjny HTML zawiera wbudowany CSS z tym selektorem; sprawdzam atrybut (`data-theme-heading="`).
- Pełny e2e lokalnie: testy przeglądarkowe padają na braku `agent-browser` w kontenerze (CI go ma); T-33 padło raz: znacznik `theme-color` z `generateViewport` ściga się z metadanymi w `<head>`. Poprawka w normalizacji `guest-compare.ts` (znacznik na koniec, treść porównywana) z testem jednostkowym; potem T-33 12/12. `health` pada tylko lokalnie (wyłącza bazę, a lokalny serwer z `TEST_DATABASE_URL` nie jest kontenerem testu); w CI zielone.
- Przegląd kodu (pod-agent ze świeżym kontekstem, bez blokerów): usunięty przypadkowy `packages/db/src/migrations/.snapshot-shots.json` (artefakt `migration:up` na lokalnej bazie do zrzutów), `cache` na odczyt motywu, motyw spoza list = brak motywu, kolor tekstu zależny od akcentu; AC5 odznaczone z opisem w „Realizacji”.
- Docs: `docs/DESIGN_SYSTEM.md` §5b, `docs/DATA_MODEL.md` (`settings.theme`), `.ai/docs/commands.md` (`restaurant:theme`). Test e2e `restaurant-theme.e2e.test.ts` i scenariusze `.ai/qa/restaurant/restaurant-007`–`009` z wierszami w `INDEX.md`.

## Weryfikacja
- `npm run typecheck`: OK. `npm run lint`: OK.
- `npm test` (po poprawkach z przeglądu): core 1068, app 685, db 138, ui 62, testkit 686 (1 pominięty jak dotąd).
- `npm run test:db` na lokalnym PostgreSQL 16 (`TEST_DATABASE_URL`): 11 plików, 268 testów, w tym `restaurant-theme.integration.test.ts` i kontrakt na PostgreSQL.
- `npm run build` (granice, `check:design`, mockupy, aplikacja): OK.
- e2e `restaurant-theme.e2e.test.ts`: 3/3 na zbudowanej aplikacji i PostgreSQL. Po poprawkach: `restaurant-theme` + `access-boundaries-guest` 7/7.
- `npm run check:qa`: 169 scenariuszy, wszystkie powiązane.
- Zrzuty 390 i 1440 px (Halka z motywem Il Padrino w trybie demo, `next start` na PostgreSQL): bez poziomego przewijania i bez błędów konsoli; nagłówek grafitowy, akcent przyciemniony błękit, nagłówki kursywą, w stopce „DEMO · BeyondWine”.

## Wynik
Kod PR1 gotowy; CI na PR #224 zielone (lint, unit, build, database, e2e, secrets, a11y, design, image, CodeQL). Zostaje (właściciel): na produkcji `restaurant:create` dla `il-padrino`, `restaurant:theme` z `--demo-since`, w panelu język treści PL, import `menu.csv` i `wines.csv`, przegląd par, publikacja (AC1–AC4). Dług: producenci „Il Padrino (selekcja)” do potwierdzenia z restauracją (Q5).

## Lekcje
Brak.
