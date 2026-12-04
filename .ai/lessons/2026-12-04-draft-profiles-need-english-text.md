---
date: 2026-12-04
updated:
area: import
status: active
source: .ai/runs/2026-12-04-il-padrino-data-engine.md
promoted:
---

# Menu do importu ma bazową treść po angielsku, a polską w kolumnach `_pl`

## Kontekst
Przygotowanie menu Il Padrino (51 dań, opisy po polsku ze strony restauracji). Symulacja importu pokazała, że szkice profili dań prawie wszystkie wychodzą jako `vegetable` bez obróbki, więc propozycje silnika są przypadkowe.

## Przyczyna
`draftDishProfile` w `packages/core/src/engine/drafts.ts` rozpoznaje białko i obróbkę wyłącznie po angielskich słowach (`beef`, `goose`, `prawn`, `grilled`…), w ustalonej kolejności. Do tego kilka słów wygrywa wcześniej: `mousse` daje deser (stek z „carrot mousse” był deserem), `tenderloin` daje wołowinę także przy „pork tenderloin”, `bacon` daje wieprzowinę w sałatce z kurczakiem. Podobnie `draftWineProfile` zna tylko kilkanaście szczepów i szuka całego napisu, więc kupaż („Negroamaro, Primitivo”) dostaje profil domyślny.

## Reguła
Plik menu dla importu buduj z nazwą i opisem po angielsku w kolumnach bazowych, a oryginał wstaw do `name_pl` i `description_pl`. Język treści restauracji zostaw `en`. Przed oddaniem pliku sprawdź szkice profili symulacją (`mapTable` + `buildRows` + `draftDishProfile` + `pairingScore`) i popraw sformułowania, które myli kolejność reguł, nie zmieniając sensu dania.

## Jak sprawdzić
Uruchom symulację na pliku i policz białka: żadne danie główne nie może wyjść jako `dessert`, a `vegetable` tylko przy daniach bez mięsa i ryby.
