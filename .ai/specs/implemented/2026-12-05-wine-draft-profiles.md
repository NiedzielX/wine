---
status: implemented
created: 2026-12-05
owner: Filip Niedziela
related: [.ai/specs/2026-12-04-il-padrino-tenant.md (Q6), .ai/runs/2026-12-05-wine-draft-profiles.md, .ai/specs/research/2026-12-04-il-padrino/engine-preview.md]
superseded_by:
reviewed_by: niezależny pod-agent (świeży kontekst), 2026-12-05
review_independence: different-session   # pod-agent tego samego modelu ze świeżym kontekstem, uruchomiony z sesji autora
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
- R5 Funkcja pozostaje czysta i deterministyczna (bez dat, losowości i sieci, zaokrąglenie `Math.round`); wywołanie bez `hints` zwraca to samo co dziś dla pojedynczych szczepów, które tabela już znała. Świadoma zmiana: wina musujące bez znanego szczepu (kwasowość 4, ciało 2) i szampan (R3, także przy znanym szczepie).
- R6 Import (`import-service.ts`), walidacja importu (`validate.ts`, zgadnięty styl) i dodanie wina w panelu (`catalog-edit-rules.ts`) przekazują nazwę i region wina.
- R7 Kolor kupażu bez podanego stylu bierze się z dominującego (pierwszego znanego) szczepu. Słowa z etykiety są dopasowywane jako całe słowa (Dolcetto, „Nice”, Rosemount, Brut Réserve nie trafiają).

## Kryteria akceptacji
- [x] AC1 Testy w `packages/core/tests/engine.test.ts` (blok `describe('draftWineProfile')`): każdy szczep z R1 daje profil inny niż domyślny; kupaż „Negroamaro, Primitivo” daje średnią z wagą; „Viura, Chardonnay” ≠ domyślny; Prosecco (Glera) ≠ Cordon Rouge (Champagne) ≠ Ice Extra (słodycz 2); „Crianza” ma dąb ≥ 2; nieznany szczep = jak dziś; dotychczasowe asercje (Nebbiolo, Chardonnay + Champagne Brut) bez zmian.
- [x] AC2 Test na 19 winach karty Il Padrino (wpisanych w test z `wines.csv`): jedyna para identycznych profili (styl + poziomy) to dwa Prosecco z Glery; żadne wino nie ma profilu domyślnego (dziś 16).
- [x] AC3 `npm run engine:matrix` i test złoty (`engine-golden.test.ts`) dla Halki bez zmian (Halka ma profile potwierdzone).
- [x] AC4 `npm run lint`, `typecheck`, `test`, `build` zielone; wpis w `docs/RECOMMENDATION_ENGINE.md` (sekcja o szkicach).

## Projekt rozwiązania
1. `packages/core/src/engine/drafts.ts`: rozszerzona `GRAPE_DEFAULTS` z aliasami, normalizacja klucza (`normalize('NFD')`, bez diakrytyków, małe litery), `grapeBlend(grape)` (R2), `draftWineProfile(grape, styleHint, hints?)` z R3–R4. Sygnatura zgodna wstecz (trzeci argument opcjonalny); mockups wołają bez niego.
2. `packages/core/src/import/import-service.ts` i `services/catalog/catalog-edit-rules.ts`: przekazanie `{ name, region }`.
3. Testy (AC1); symulacja karty Il Padrino skryptem z poprzedniego przebiegu, wyniki w `engine-preview.md` (AC2).
4. `docs/RECOMMENDATION_ENGINE.md`: opis reguł szkicu wina.

## Ryzyka i otwarte pytania
- **Remisy w wyniku zostają tam, gdzie punktacja nie patrzy na różniące się cechy:** trzy szampany Mumm mają teraz różne profile, ale do burraty czy carpaccio nadal mają ten sam Match Score, bo reguły punktacji przy tych daniach nie używają słodyczy ani owocowości. To sprawa wag silnika (poza zakresem); kolejność ustalają pary sommeliera i wybory restauracji.
- Wartości tabeli to typowe profile szczepów (źródło: wiedza sommelierska, nie pomiar); szkic i tak potwierdza personel. Zmiana nie dotyka win już zaimportowanych (ich profil jest zapisany).
- Średnia kupażu może zaniżyć charakter wina z jednym dominującym szczepem; waga 2 dla pierwszego to kompromis.

## Przegląd niezależny
Pod-agent ze świeżym kontekstem, 2026-12-05. Uwzględnione: uwzględnione: wartości szczepów mają jedno źródło (tabela w kodzie, opis w `docs/RECOMMENDATION_ENGINE.md` §11.1); Turbiana = verdicchio, nie trebbiano; pinot gris osobno od pinot grigio; dopisane moscato, lambrusco, dolcetto, fiano, falanghina, verdicchio, grillo, nerello mascalese, pinot meunier, xarel·lo, mencía, aliasy mourvèdre; granice słów i testy negatywne (Dolcetto, Nice, Rosemount, Brut Réserve); `validate.ts` też przekazuje wskazówki; kolor kupażu (R7); łączniki „and/e/y/i” i procenty; reguła szampana także przy znanym szczepie, świadoma zmiana zapisana w R5; AC2 jako test zamiast skryptu; normalizacja kluczy (grüner veltliner nadal trafia).

## Realizacja
Zaimplementowane w PR „engine: richer wine draft profiles” (gałąź `engine/wine-draft-profiles`), log `.ai/runs/2026-12-05-wine-draft-profiles.md`. Wszystkie AC sprawdzone testami (`packages/core/tests/engine.test.ts`, blok `draftWineProfile`), `engine:matrix` bez zmian. Kod powstał na polecenie właściciela w rozmowie (2026-12-05), zanim status zmienił się na `approved`. Status ustawia człowiek: po zmianie na `approved` i merge'u agent przenosi plik do `implemented/`. Odstępstwa: Turbiana jako verdicchio (zamiast „trebbiano di lugana” z R1); aromatyczność +1 dla rosé i win półwytrawnych (rozróżnia szampany Mumm); szampan także przy znanym szczepie.

Zmergowane jako #227 (commit `e01442f`, 2026-12-05). Przed mergem: przegląd niezależny jako osobna sekcja (wymóg `check:context`) i poprawka zgłoszenia CodeQL `js/polynomial-redos` w `grapeKey` (procenty usuwane słowo po słowie, test na 100 000 cyfr).
