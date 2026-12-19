---
started: 2026-12-05 10:44
ended: 2026-12-05 10:54
agent: Claude Code
spec: .ai/specs/implemented/2026-12-05-wine-draft-profiles.md
outcome: success
related: [.ai/specs/2026-12-04-il-padrino-tenant.md, .ai/runs/2026-12-04-il-padrino-data-engine.md]
---

# Szkic profilu wina rozróżnia włoskie i hiszpańskie szczepy, kupaże i style musujące

## Zadanie
Właściciel (2026-12-05, w rozmowie): „profile win są w większości takie same … to tutaj ulepszmy”. To droga (b) z Q6 specyfikacji Il Padrino: rozszerzyć reguły szkicu profilu wina w `packages/core/src/engine/drafts.ts`.

## Przebieg
- 10:44 Zmergowano #225 (polecenie właściciela „akceptuję merge 225”). Gałąź `engine/wine-draft-profiles` od `main`.
- Specyfikacja `2026-12-05-wine-draft-profiles` (draft). Polecenie właściciela w rozmowie traktuję jako zgodę na zakres; status `approved` ustawia człowiek (hook), więc PR czeka na tę zmianę przed merge.

- Przegląd specyfikacji (pod-agent, świeży kontekst): uwagi wpisane w spec i wdrożone (aliasy, brakujące szczepy, granice słów, `validate.ts`, kolor kupażu, AC2 jako test).
- `packages/core/src/engine/drafts.ts`: tabela ok. 50 szczepów z aliasami, `grapeKey` (bez diakrytyków i procentów), `grapeBlend` (średnia, pierwszy ×2), `draftWineProfile(grape, style, hints?)`: szampan, słowa z etykiety. Wywołania z nazwą i regionem: `import-service.ts`, `validate.ts`, `catalog-edit-rules.ts`.
- Ślepa uliczka: trzy szampany nadal remisują w Match Score mimo różnych profili, bo punktacja nie używa słodyczy ani owocowości przy tych daniach. Zmiana wag jest poza zakresem i zapisana w spec (Ryzyka).
- `docs/RECOMMENDATION_ENGINE.md` §11.1, odświeżony `engine-preview.md`.
- 11:05 CodeQL (js/polynomial-redos) na `grapeKey`: wyrażenie `\d+([.,]\d+)?\s*%` na długim ciągu cyfr było kwadratowe. Zastąpione usuwaniem procentów słowo po słowie (wzorce zakotwiczone, liniowe); test: „80 %” i 100 000 cyfr poniżej 500 ms. `npm test -w @wine-match/core`: 1122 passed, `tsc` OK.

## Weryfikacja
- `npm run lint`: 0 ostrzeżeń; `npm run typecheck`: OK.
- `npm test`: core 1122, db 138, ui 62, testkit 685, app 686 (1 pominięty): wszystkie zielone.
- `npm run build`: OK (kod 0). `npm run check:context`: 0 błędów.
- `npm run test:db` (lokalny PostgreSQL 16): 268 zielonych.
- `npm run engine:matrix`: wynik identyczny jak na `main` (diff pusty), bo Halka ma profile potwierdzone.
- Symulacja karty Il Padrino: 0 win z profilem domyślnym (było 16), identyczne profile tylko 2× Prosecco (Glera).

## Wynik
Szkice profili win rozróżniają karty włoskie i hiszpańskie. Spec czeka na `approved` od właściciela przed merge. Dług: remisy Match Score między winami o różnych profilach, gdzie punktacja nie używa różniących je cech (osobna specyfikacja wag, jeśli właściciel zechce).

## Lekcje
Brak (reguły opisane w `docs/RECOMMENDATION_ENGINE.md` §11.1).
