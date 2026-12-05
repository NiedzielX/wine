---
started: 2026-12-04 19:15
ended: 2026-12-04 19:33
agent: Claude Code
spec: .ai/specs/2026-12-04-il-padrino-tenant.md
outcome: success
related: [.ai/runs/2026-12-04-il-padrino-theme.md]
---

# Dane Il Padrino przygotowane pod silnik: tłumaczenia, opisy win, podgląd propozycji

## Zadanie
Właściciel: „mamy całe menu? czy wina są dobrane? ich opisy? rangi sommeliera? uzupełnij, jeśli nie”. Scalono #224 na jego polecenie.

## Przebieg
- Symulacja importu (prawdziwe `mapTable`, `buildRows`, `draftDishProfile`, `draftWineProfile`, `pairingScore`, skrypt w scratchpadzie): przy polskich opisach szkice profili dań wychodziły prawie wszystkie jako „warzywne”, bo reguły szkicu znają tylko angielskie słowa.
- `menu.csv`: treść bazowa po angielsku (tłumaczenie opisów, nazwy włoskie bez zmian, gęsie dania po angielsku), oryginał w `name_pl`, `description_pl`; poprawione literówki oryginału („fcaccia”, „balsamiczy”, „Straciatella”), wiersz pisany wielkimi literami zapisany normalnie. Sformułowania dobrane pod reguły szkicu: „purée” zamiast „mousse” (stek i pierogi wychodziły jako deser), „pork loin” zamiast „pork tenderloin” (wieprzowina wychodziła jako wołowina).
- `wines.csv`: region i kraj po angielsku z `region_pl`, `country_pl`; krótkie ogólne opisy stylu `tasting_note_en/pl` (szczep i region, do potwierdzenia z restauracją).
- `engine-preview.md`: top 3 propozycji silnika na danie i profile win.
- Specyfikacja: aktualizacja sekcji Dane, R7 (język treści zostaje `en`), nowe Q6 (profile win: 16 z 19 domyślnych; panel albo osobna spec reguł szkicu).
- Nie zrobiono celowo: par „sommeliera”. Etykietę daje tylko zatwierdzenie człowieka w panelu (§7, „Sommelier ponad modelem”).

## Weryfikacja
- Importer na obu plikach: 0 błędów (menu 51, wina 19).
- Profile dań: białko rozpoznane w 51/51 (wołowina 6, wieprzowina 13, drób 7, owoce morza 6, ryba 1, nabiał 10, grzyby 3, warzywa 1, desery 4).
- `npm run check:context`: 0 błędów.

## Wynik
Dane gotowe do importu w panelu bez zmiany języka treści. Otwarte: profile win (Q6), producenci tymczasowi (Q5), zatwierdzenie par przez człowieka.

## Lekcje
- [.ai/lessons/2026-12-04-draft-profiles-need-english-text.md](../lessons/2026-12-04-draft-profiles-need-english-text.md)
