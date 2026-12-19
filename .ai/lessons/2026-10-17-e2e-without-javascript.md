---
date: 2026-10-17
updated: 2026-12-19
area: tooling
status: active
source: .ai/runs/2026-10-17-e10-f2-opportunity-screens.md
promoted:
---

# E2E „bez JavaScriptu” w agent-browser: blokuj skrypty przed pierwszą stroną, klikaj przez `eval`

## Kontekst
E10 F2 wymagał E2E A6/A14 bez JavaScriptu (AC8). agent-browser 0.39.1 nie ma przełącznika „JavaScript off”. Pierwsza próba (`network route '**/*.js' --abort` po zalogowaniu) nic nie dała: `window.next.router` istniał, strona była zhydratowana. Selektor `button:has-text("…")` (Playwright) kończył się błędem `click … failed`.

## Przyczyna
Skrypty Next.js wczytane przy pierwszej stronie trafiają do pamięci podręcznej przeglądarki; kolejne nawigacje biorą je z cache i trasa (`route`) ich nie widzi. agent-browser przyjmuje zwykłe selektory CSS, bez rozszerzeń Playwrighta.

## Reguła
- Sesja bez JS: `open about:blank` → `network route '**/*.js' --abort` → dopiero potem logowanie i strony (logowanie panelu działa bez JS). Sprawdź w teście, że `window.next?.router` nie istnieje.
- Przycisk po tekście: `eval` z `[...document.querySelectorAll(scope + ' button')].find((b) => b.textContent.trim() === text).click()` — natywny klik wysyła formularz jak przeglądarka bez JS (skrypt strony nie działa, `eval` przez CDP tak). Zakres zawężaj CSS `form:has(input[name="pairingId"][value="…"])`.
- Odczyt danych do testu: `eval` z `fetch('/api/v1/…').then((r) => r.text())` w zalogowanej stronie (to samo pochodzenie, ciasteczko sesji idzie samo).
- Ekran z `loading.tsx` (grupa `(lists)`) sprawdzaj w drugiej sesji z JS.
- Lokalnie: `AGENT_BROWSER_BIN` na kopię 0.39.1 poza repo, `AGENT_BROWSER_EXECUTABLE_PATH` na systemowy Chrome, `TEST_DATABASE_URL` na `embedded-postgres` (lekcja `postgres-without-docker`) — `npm run test:e2e` przechodzi bez Dockera.

- (2026-12-19) `agent-browser eval` wypisuje wynik już jako JSON: zwracaj z `eval` samą wartość (tablicę, obiekt) i rób jedno `JSON.parse`. `JSON.stringify(...)` w `eval` daje podwójne kodowanie — `JSON.parse` zwraca wtedy napis, a pętla `for (const id of …)` cicho iteruje po znakach (test „nie znalazł” danych, choć strona je ma). Źródło: `.ai/runs/2026-12-19-e18-f3-wine-list.md`.
- (2026-12-19) Na Linuksie bez Dockera też działa: `npm install --ignore-scripts agent-browser@0.39.1` w katalogu poza repo, `chmod +x …/bin/agent-browser-linux-x64`, `AGENT_BROWSER_BIN` na tę binarkę, `TEST_DATABASE_URL` na lokalny PostgreSQL; wybrane pliki: `npx vitest run --config vitest.e2e.config.ts tests/e2e/<plik>` w `packages/app` (po `npm run build`).
- (2026-10-19) Proxy usuwające `<script>` przed `next start` musi przekazywać metodę, ciało, ciasteczka i ustawiać `x-forwarded-host` na swój `Host` (Node `fetch` nie pozwala ustawić `host`): bez tego akcja serwerowa (logowanie, upload) kończy się „Invalid Server Actions request” (Origin ≠ forwarded host). Plik w przeglądarce bez skryptów strony: `DataTransfer` w `eval` + natywny klik przycisku.

## Jak sprawdzić
`packages/app/tests/e2e/opportunities.e2e.test.ts`, test „the page has no script running” (`window.next?.router` → `false`).
