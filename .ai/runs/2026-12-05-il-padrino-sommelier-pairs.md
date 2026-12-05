---
started: 2026-12-05 10:30
ended: 2026-12-05 11:06
agent: Claude Code
spec: .ai/specs/2026-12-04-il-padrino-tenant.md (AC4: pary sommeliera przed publikacją)
outcome: success
related: [.ai/runs/2026-12-04-il-padrino-data-engine.md, .ai/runs/2026-12-05-wine-draft-profiles.md]
---

# Pary sommeliera dla demo Il Padrino i polecenie, które zatwierdza je jednym ruchem

## Zadanie
Właściciel (2026-12-04/05): demo Il Padrino ma mieć pary sommeliera gotowe bez klikania („to demo, to ma być przykład”). Zestaw: wino główne i alternatywa z krótkim komentarzem PL/EN dla każdego z 51 dań, zatwierdzane na koncie restauracji.

## Przebieg
- API panelu nie pozwala znaleźć id wina po nazwie (lista par zwraca same id, a wino bez propozycji silnika nie pojawia się nigdzie). Zamiast skryptu HTTP z hasłem: polecenie operatora `restaurant:pairings` (`packages/db/scripts/restaurant-pairings.ts`), wzorem `restaurant:theme`. Zapis przez `SommelierService` z `core` (reguły par, historia decyzji), autor to aktywne konto owner/manager/sommelier tej restauracji, wskazane e-mailem; hasło niepotrzebne, bo operator i tak ma bazę.
- `sommelier-pairs.csv`: 102 pary (51 × główne + alternatywa), komentarze ≤ 140 znaków w EN (język treści) i PL, użyte wszystkie 19 win. Dobór sommelierski, punkt wyjścia `engine-preview.md`; świadome odstępstwa od silnika tam, gdzie reguła klasyczna jest pewna (Chianti do pizzy i ragù, Pecorino do cacio e pepe, Lugana do carbonary, białe do karczochów).
- Desery: karta nie ma wina słodkiego; główne to Mumm Ice Extra (najbardziej owocowe), przy fondancie komentarz mówi to wprost.
- Każda nazwa jest rozwiązywana przed zapisem (jedna nieznana = nic nie zapisane); ponowne uruchomienie niczego nie zmienia; para odrzucona wcześniej jest przywracana i zatwierdzana.

- Wpadka: zbudowałem tymczasową gałąź (pary + #227) do pełnego przebiegu, a potem usunąłem ją razem z commitem roboczym. Pliki odzyskane z refloga (`git cherry-pick -n`), nic nie zginęło.
- Dokumentacja: wiersz w `.ai/docs/commands.md` (limit 24576 B: skrócony wiersz `restaurant:theme`), wpis w „Realizacji” spec Il Padrino.

## Weryfikacja
- `packages/db/tests/restaurant-pairings.test.ts` (17, bez bazy: CSV, argumenty, plan na repozytoriach w pamięci z danymi Halki, idempotencja, przywrócenie pary odrzuconej, odmowa bez zapisu) i `restaurant-pairings.integration.test.ts` (3, PostgreSQL: konto kelnera i nieznane danie dają kod 1 i niezmienione tabele `pairing` i `sommelier_decision`; zapis jako sommelier z historią decyzji; ponowne uruchomienie bez zmian).
- Pełny przebieg lokalnie (PostgreSQL 16, baza `wm_padrino`, `next start` z gałęzią + #227): `restaurant:create` → `restaurant:theme` → import `menu.csv` (51, 0 błędów) i `wines.csv` (19, 192 propozycje) przez API → `restaurant:pairings` (64 dodane, 38 zatwierdzone; drugie uruchomienie: 102 bez zmian) → publikacja (wersja 1) → `/r/il-padrino` 200, Carbonara: „Para sommeliera” Lugana Novacorte z komentarzem PL, alternatywa Cordon Rouge z pieczęcią, propozycje silnika bez pieczęci, stopka „DEMO · BeyondWine”; 390 i 1440 px bez poziomego przewijania, 0 błędów konsoli.
- `npm run lint` OK, `typecheck` OK, `npm test` (core 1068, db 155, ui 62, testkit 685, app 686) zielone, `npm run test:db` 271 zielonych, `npm run build` OK, `check:context` 0 błędów, `secrets:scan` czysto.

## Wynik
Gotowe do produkcji po imporcie: jedno polecenie operatora i publikacja. Hasło właściciela nie jest potrzebne ani zapisane. Producent dwunastu win to wciąż tymczasowe „Il Padrino (selekcja)” (do uzupełnienia, gdy restauracja poda dane).

## Lekcje
Brak nowych (polecenie opisane w `commands.md` i w nagłówku skryptu).
