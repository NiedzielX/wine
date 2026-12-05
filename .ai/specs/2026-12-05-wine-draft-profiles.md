---
status: draft
created: 2026-12-05
owner: Filip Niedziela
related: [.ai/specs/2026-12-04-il-padrino-tenant.md (Q6), .ai/runs/2026-12-05-wine-draft-profiles.md, .ai/specs/research/2026-12-04-il-padrino/engine-preview.md]
superseded_by:
---

# Szkic profilu wina: szczepy włoskie i hiszpańskie, kupaże, style musujące

## Problem
Przy imporcie karty win silnik tworzy szkic profilu wina z szczepu i stylu (`draftWineProfile` w `packages/core/src/engine/drafts.ts`). Tabela `GRAPE_DEFAULTS` zna 15 szczepów i szuka **całego** napisu, więc kupaż „Negroamaro, Primitivo” nie trafia w nic. Na karcie Il Padrino 16 z 19 win dostaje ten sam profil domyślny (kwasowość 3, ciało 3, owocowość 3…). Skutek: propozycje silnika remisują (np. Prosecco, Cordon Rouge i Ice Extra mają ten sam wynik do burraty), a kolejność rozstrzyga `id`, nie wino. Każda restauracja z kartą włoską lub hiszpańską ma ten sam problem.

## Cel i zakres
Szkic profilu ma odróżniać typowe wina z kart restauracji, zanim sommelier je potwierdzi.
**Poza zakresem:** wagi i reguły punktacji silnika (`pairingScore`, reguły `rule`), profile potwierdzone (`source: confirmed`, w tym Halka), szkic profilu dania, lokalny LLM.

## Wymagania
- R1 Tabela szczepów obejmuje co najmniej: glera, vermentino, pecorino, traminer / gewürztraminer (z odmianą „traminer aromatico”), viura / macabeo, trebbiano (z „trebbiano di lugana” / turbiana), viognier, pinot grigio / pinot gris, garganega, albariño, verdejo, negroamaro, primitivo / zinfandel, malbec, graciano, garnacha / grenache, canaiolo (nero), montepulciano, nero d'avola, barbera, aglianico, corvina, cabernet franc, monastrell, oraz aliasy (shiraz = syrah, pinot nero = pinot noir). Wielkość liter i znaki diakrytyczne nie mają znaczenia.
- R2 Kupaż: pole szczepu dzielone po `,` `/` `;` `&` `+`. Profil to średnia znanych szczepów, pierwszy (dominujący, `DATA_MODEL`) z wagą 2, kolejne z wagą 1, zaokrąglona. Nieznane szczepy są pomijane; gdy żaden nie jest znany, zachowanie jak dziś.
- R3 Wina musujące bez znanego szczepu: kwasowość 4, ciało 2. Szampan (region lub nazwa zawiera „champagne”/„szampan”): kwasowość 4, ciało 3, aromatyczność 2.
- R4 Wskazówki z nazwy wina (nowy opcjonalny argument `hints: { name?, region? }`): „rosé/rose” daje owocowość +1 (a styl `rose`, jeśli wino nie jest musujące, a styl nie został podany), „demi-sec”, „ice”, „doux”, „dolce”, „amabile” dają słodycz 2, „extra dry” daje słodycz 1, „crianza” daje dąb ≥ 2, „reserva”, „riserva”, „barrique” dają dąb ≥ 3.
- R5 Funkcja pozostaje czysta i deterministyczna (bez dat, losowości i sieci); wywołanie bez `hints` zwraca to samo co dziś dla szczepów, które tabela już znała.
- R6 Import (`import-service.ts`) i dodanie wina w panelu (`catalog-edit-rules.ts`) przekazują nazwę i region wina.

## Kryteria akceptacji
- [ ] AC1 Testy w `packages/core/tests/engine.test.ts` (blok `describe('draftWineProfile')`): każdy szczep z R1 daje profil inny niż domyślny; kupaż „Negroamaro, Primitivo” daje średnią z wagą; „Viura, Chardonnay” ≠ domyślny; Prosecco (Glera) ≠ Cordon Rouge (Champagne) ≠ Ice Extra (słodycz 2); „Crianza” ma dąb ≥ 2; nieznany szczep = jak dziś; dotychczasowe asercje (Nebbiolo, Chardonnay + Champagne Brut) bez zmian.
- [ ] AC2 Na karcie Il Padrino (`wines.csv`) najwyżej 2 wina mają profil identyczny z innym winem tej karty (dziś 16); zaktualizowany `engine-preview.md` pokazuje mniej remisów w top 3.
- [ ] AC3 `npm run engine:matrix` i test złoty (`engine-golden.test.ts`) dla Halki bez zmian (Halka ma profile potwierdzone).
- [ ] AC4 `npm run lint`, `typecheck`, `test`, `build` zielone; wpis w `docs/RECOMMENDATION_ENGINE.md` (sekcja o szkicach).

## Projekt rozwiązania
1. `packages/core/src/engine/drafts.ts`: rozszerzona `GRAPE_DEFAULTS` z aliasami, normalizacja klucza (`normalize('NFD')`, bez diakrytyków, małe litery), `grapeBlend(grape)` (R2), `draftWineProfile(grape, styleHint, hints?)` z R3–R4. Sygnatura zgodna wstecz (trzeci argument opcjonalny); mockups wołają bez niego.
2. `packages/core/src/import/import-service.ts` i `services/catalog/catalog-edit-rules.ts`: przekazanie `{ name, region }`.
3. Testy (AC1); symulacja karty Il Padrino skryptem z poprzedniego przebiegu, wyniki w `engine-preview.md` (AC2).
4. `docs/RECOMMENDATION_ENGINE.md`: opis reguł szkicu wina.

## Ryzyka i otwarte pytania
- Wartości tabeli to typowe profile szczepów (źródło: wiedza sommelierska, nie pomiar); szkic i tak potwierdza personel. Zmiana nie dotyka win już zaimportowanych (ich profil jest zapisany).
- Średnia kupażu może zaniżyć charakter wina z jednym dominującym szczepem; waga 2 dla pierwszego to kompromis.

## Realizacja
