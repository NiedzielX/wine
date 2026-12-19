---
date: 2026-10-16
updated: 2026-12-19
area: tooling
status: active
source: .ai/runs/2026-10-16-e10-f1-opportunities-core.md
promoted:
---

# Bez Dockera uruchom PostgreSQL z `embedded-postgres` poza repozytorium; po migracji odśwież wszystkie cztery snapshoty

## Kontekst
Na maszynie agenta nie ma Dockera ani `psql`, więc `npm run test:db` (testcontainers), `db:migration:create` i `schema:check` wcześniej pomijano („pokryje CI”). Przy nowej tabeli migracja musi powstać z generatora i przejść `schema:check` w tym samym przebiegu (AGENTS §1.3).

## Przyczyna
`testcontainers` wymaga Dockera; `TEST_DATABASE_URL` wymaga działającego serwera. Migrator MikroORM zapisuje snapshot schematu per nazwa bazy (`.snapshot-<db>.json` w `packages/db/src/migrations`): `winematch` (CLI), `winematch_db_test` (`test:db`), `winematch_test`, `winematch_e2e`.

## Reguła
- Zainstaluj `embedded-postgres` (np. `17.10.0-beta.17`, binaria PostgreSQL z npm) w katalogu tymczasowym **poza repozytorium**, uruchom go skryptem Node w tle (port np. 54329) i podawaj `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:54329/postgres` do `npm run test:db`, a `DATABASE_URL=…/winematch` do `db:migrate`, `db:migration:create` i `schema:check`. Bazy zakładaj klientem `pg` z `node_modules` projektu.
- `npm run db:migration:create -- --name x` nie przekazuje nazwy; wołaj `npx mikro-orm migration:create --name=x` w `packages/db`.
- Po nowej migracji zastosuj ją też na bazach `winematch_test` i `winematch_e2e` (`db:migrate` z ich `DATABASE_URL`) i uruchom `test:db`, żeby wszystkie cztery snapshoty miały tę samą zmianę (tak jak w PR #34).

- (2026-10-17) Równoległe pod-agenty jednej sesji **dzielą katalog scratchpad**: każdy agent zakłada własny podkatalog (np. `scratchpad/<gałąź>/`) z własnym `databaseDir` i **własnym portem** (nie 54329). Wspólny `databaseDir` kończy się błędem `initdb … exists but is not empty` albo `postmaster.pid already exists`, a wspólny serwer — kolizją baz o stałych nazwach (`winematch_db_test`, `winematch_e2e`) przy równoległym `test:db`. Cudzego serwera nie zatrzymuj.
- (2026-10-19) Wspólny scratchpad bywa czyszczony przez inne agenty w trakcie przebiegu (zniknął katalog z danymi i działający serwer). Gdy `test:db` nagle daje `ECONNREFUSED`, sprawdź katalog: odtwórz go (kopia `node_modules` z `embedded-postgres`, `start.mjs` z własnym portem), uruchom ponownie, potem `db:migrate` na `winematch`, `winematch_test`, `winematch_e2e` i `db:seed`. Gdy nie ma czego skopiować (cały scratchpad wyczyszczony), zainstaluj od nowa `npm install embedded-postgres@17.10.0-beta.17 agent-browser@0.39.1` w swoim podkatalogu; npm 11 pomija skrypty instalacyjne (`install-scripts`), więc uruchom ręcznie `node scripts/hydrate-symlinks.js` w `node_modules/@embedded-postgres/darwin-arm64` (to jego `postinstall`; z nim serwer wstał od razu). Polecenia z ruchomymi ścieżkami trzymaj w skrypcie `.sh` w tym podkatalogu — agent w worktree odrzuca złożone polecenia ze zmiennymi.
- E2E bez przeglądarki (żądania bez JS) da się uruchomić lokalnie: `TEST_DATABASE_URL=… npx vitest run --config vitest.e2e.config.ts tests/e2e/<plik> -t "<opis bloku>"` w `packages/app` po `npm run build` — bloki z `agent-browser` zostają pominięte.

- (2026-11-16) Na Linuksie jako root `embedded-postgres` kończy się `spawn … initdb EACCES` (postgres nie startuje jako root). Użyj systemowego PostgreSQL 16 jako użytkownika `postgres`: `runuser -u postgres -- /usr/lib/postgresql/16/bin/initdb -D <katalog> -A trust -U postgres`, `pg_ctl -D <katalog> -o "-p <port> -k /tmp" start`, potem `TEST_DATABASE_URL=postgres://postgres@localhost:<port>/postgres`; `global-setup` sam zakłada i migruje `winematch_e2e` (nie twórz jej wcześniej). Świeży worktree: `npm install` wymaga npm 11 (`npx npm@11.6.2 ci --engine-strict=false`) i dowiązania `@mikro-orm/*` (lekcja `mikro-orm-cli-in-nested-worktree`); „No test files found” + `code.charCodeAt` w `vitest.e2e` maskuje błąd `global-setup` (np. 7.2.2 vs 7.2.5).

- (2026-12-19) Pełne e2e z przeglądarką lokalnie: `npm i --ignore-scripts agent-browser@0.39.1` w podkatalogu scratchpadu (paczka ma gotowe binaria w `bin/`), `AGENT_BROWSER_BIN=<…>/bin/agent-browser-linux-x64` i `AGENT_BROWSER_EXECUTABLE_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` (Chromium Playwrighta, bez pobierania przeglądarki). Katalog danych PostgreSQL załóż w `/var/lib/postgresql/<nazwa>`: użytkownik `postgres` nie przejdzie przez katalogi scratchpadu (`Permission denied`). `browser.run('eval', …)` zwraca już JSON: nie owijaj wyrażenia w `JSON.stringify`, bo dostaniesz napis w napisie.

## Jak sprawdzić
`git diff --stat packages/db/src/migrations/` pokazuje tę samą liczbę zmian w czterech snapshotach; `npm run schema:check -w @wine-match/db` → „No changes required”; `npm run test:db` przechodzi lokalnie.
