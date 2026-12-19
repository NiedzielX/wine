---
started: 2026-12-05 11:52
ended: 2026-12-05 12:05
agent: Claude Code
spec: .ai/specs/2026-12-04-il-padrino-tenant.md (R1, AC1–AC4: restauracja, motyw, import, pary, publikacja; polecenie operatora)
outcome: success
related: [.ai/runs/2026-12-05-il-padrino-sommelier-pairs.md, .ai/runs/2026-12-04-il-padrino-theme.md]
---

# Jedno polecenie operatora, które stawia demo Il Padrino na bazie PostgreSQL, i krok w workflowie `Demo database`

## Zadanie
Pod-agent na zlecenie agenta głównego: `npm run demo:il-padrino` (idempotentne: restauracja i właściciel, motyw, import menu i karty win przez `ImportService`, pary sommeliera przez `applyPairs`, publikacja przez `PublishService` tylko przy zmianach) oraz wejście `il_padrino` w `.github/workflows/demo-database.yml`, żeby właściciel tylko kliknął „Run workflow”. Gałąź `demo/il-padrino-one-shot` od `origin/demo/il-padrino-sommelier-pairs` (PR #228).

## Przebieg
- Gałąź `demo/il-padrino-one-shot` od `origin/demo/il-padrino-sommelier-pairs` (bez upstreamu tej gałęzi).
- `packages/db/scripts/restaurant-bootstrap.ts`: zamiast prywatnego `write` eksportowane `createRestaurant` (to samo zachowanie `restaurant:create`), `pendingMigrations` i nowe `ensureOwner` (restauracja już jest: zakłada konto i członkostwo `owner`, gdy brak; inna rola albo dezaktywacja to błąd, nic nie zmienia po cichu). Wspólne `ownerAccount` zakłada konto tylko z hasłem ≥ 12 znaków.
- `packages/db/scripts/restaurant-theme.ts`: wydzielone `applyTheme(em, slug, theme|null)` → `missing | unchanged | changed`; zapis tylko przy różnicy (porównanie z posortowanymi kluczami, bo `jsonb` nie trzyma kolejności). `restaurant:theme` działa jak wcześniej.
- `packages/db/scripts/demo-il-padrino.ts` (logika, `run(argv, env, deps)`) + `run-demo-il-padrino.ts` (wejście, `announceDbTarget`), skrypt `demo:il-padrino` w obu `package.json`. Kroki: 1) restauracja i właściciel (`createRestaurant` z `allowExistingAccount` albo `ensureOwner`), 2) `applyTheme`, 3) menu, potem karta win przez `ImportService.upload` + `confirm` z `PgImportRepository` i `NodeImportFileParser` (okablowanie jak w `container.ts`); przed wysłaniem plik czytany tym samym `parse` → `mapTable` → `buildRows`: gdy żaden wiersz nie ma akcji `create`, plik jest pomijany bez zadania importu (inaczej drugi przebieg zostawiałby wiersz `import_job`); wiersze z błędem przerywają krok, 4) `applyPairs` jako właściciel, 5) `PublishService.publish` z `expectedLatest` tylko przy `pendingChanges > 0`. Plik par walidowany przed otwarciem bazy.
- Zmiana wymagań od agenta głównego w trakcie: `DEMO_OWNER_EMAIL` / `USER_PASSWORD` opcjonalne. Bez obu właścicielem jest `wlasciciel@il-padrino.demo` („Właściciel Il Padrino (demo)”) z publicznym `DEMO_PASSWORD` z `core/src/demo/users.ts` (hashowane `hashPassword` przy zakładaniu; hasło nie jest drukowane, komunikat mówi wprost o publicznym haśle). Sam `USER_PASSWORD` bez e-maila to błąd. Prywatny e-mail maskowany (`a***@domena`), sekrety i `DATABASE_URL` wycinane z komunikatów błędów.
- `.github/workflows/demo-database.yml`: wejście `il_padrino` (domyślnie false), strażnik wymaga tylko `DEMO_DATABASE_URL`; przy `il_padrino` zatrzymuje się, gdy jest `DEMO_OWNER_PASSWORD` bez `DEMO_OWNER_EMAIL`, i ogłasza właściciela demo, gdy brak e-maila. Krok `Put Il Padrino live` po migracji i seedzie, z `PGSSLMODE: no-verify`. Piny, uprawnienia i komentarze bez zmian poza opisem nagłówka.
- `docs/DEPLOYMENT.md` §17.1 punkt 5; `.ai/docs/commands.md` jeden wiersz (plik 24568 B < 24576; skrócone dwa wtrącenia w wierszu `release:version`, żeby się zmieścić).
- 2026-12-19: poprawki po niezależnym przeglądzie (agent przerwany limitem, zmiany przejrzane i dokończone przez agenta głównego): `assertDemoOwnerAllowed` w `seed-guard.ts` (konto demo odmawiane przy chronionym `NODE_ENV` bez `ALLOW_DEMO_DATA=true`), brak konta demo obok prywatnego właściciela, test izolacji Halki, opis workflow i DEPLOYMENT §17.1 (baza demo czytana przez wdrożenie demo, `seed=false`), decyzja właściciela z 2026-12-05 (publiczne hasło demo na razie) w spec R1 i „Ryzyka”. CI `secrets` padał na zmyślonym adresie w `demo-il-padrino-cli.test.ts`: wpis w `scripts/secret-scan.allowlist.json` ze skrótem i uzasadnieniem. Rebase na `main` (po #227).

## Weryfikacja
- Ręcznie na lokalnym PostgreSQL 16 (świeża baza, `db:migrate`): pierwszy przebieg `npm run demo:il-padrino` z prywatnym właścicielem — 51 dań, 19 win (188 propozycji silnika), pary 64 dodane + 38 zatwierdzonych, wersja 1 (153 zmiany); drugi przebieg bez `USER_PASSWORD` — „already the owner”, „all 51/19 rows already imported, skipped”, „102 unchanged”, „Nothing to publish: version 1 is current”, kod 0. Baza usunięta.
- `tests/demo-il-padrino-cli.test.ts` (bez bazy: oba warianty właściciela, błędy zmiennych i argumentów, zły plik par przed bazą, maskowanie i redakcja) i `tests/demo-il-padrino.integration.test.ts` (prywatny właściciel: liczby, motyw, hasło, wersja; drugi przebieg — skrót md5 wszystkich tabel równy; właściciel demo z publicznym hasłem + idempotencja; dopisanie prywatnego właściciela do istniejącej restauracji; odmowa przy niezastosowanych migracjach).
- `npm run lint` — 0; `npm run typecheck` — 0; `npm test` — wszystkie pakiety zielone (core 1068, db 165, ui 62, app 685, testkit 686 + 1 pominięty); `npm run build` — 0; `TEST_DATABASE_URL=… npm run test:db` — 13 plików, 276 testów zielonych; `npm run check:context` — 0 błędów (27 starych ostrzeżeń); `npm run secrets:scan` — tylko wpisy z allowlisty.
- 2026-12-19 (po rebase): `npm run lint` OK, `npm run typecheck` OK, `npm test -w @wine-match/db` 168 passed, integracyjne `demo-il-padrino` + `restaurant-pairings` na PostgreSQL 16: 10 passed, `npm run secrets:scan`: wszystko na allowliście, `check:context`: 0 błędów.

## Wynik
- Działa: jedno polecenie i krok workflowu; właściciel klika „Run workflow” z `confirm=DEMO`, `il_padrino` zaznaczone (seed opcjonalny).
- Do decyzji właściciela: bez sekretów konto właściciela Il Padrino ma publiczne hasło demo — zgodnie ze zleceniem, tylko na bazie demo; po dodaniu sekretów kolejny przebieg dopisze prywatnego właściciela, konto demo zostaje (usunięcie ręcznie w panelu Zespół).
- Restauracja zostaje w stanie `onboarding` (publikacja nie zmienia `status`, tak jak w panelu).

## Lekcje
- brak (zachowania potwierdzone są w kodzie i komentarzach)
