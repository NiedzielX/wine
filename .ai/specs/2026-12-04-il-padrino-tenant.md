---
status: draft
created: 2026-12-04
owner: Filip Niedziela
related: [.ai/specs/research/2026-12-04-il-padrino/menu.csv, .ai/specs/research/2026-12-04-il-padrino/wines.csv, docs/DEPLOYMENT.md (§17, Vercel), .ai/docs/commands.md (restaurant:create, user:create), docs/DESIGN_SYSTEM.md, .ai/runs/2026-12-04-il-padrino-spec.md]
superseded_by:
author_model: not recorded
reviewed_by: not yet reviewed
review_independence: none
---

# Restauracja Il Padrino obok Halki: osobne konto, jej menu, motyw strony gościa i znak BeyondWine

## Problem
Wdrożenie pokazuje jedną restaurację, Halkę, której dane są **wymyślone** (`packages/core/src/demo/halka.ts`). Właściciel chce pokazać produkt na prawdziwej restauracji: Il Padrino (Poznań, kuchnia włoska, https://il-padrino.pl/), pod osobnym adresem, z osobnym kontem, z pełnym menu tej restauracji i stroną gościa dopasowaną do jej stylu, ale w stylu Wine Match. Do tego mały znak marki **BeyondWine** jako marki firmy.

Dziś nie ma: motywu strony gościa per restauracja (jeden `guest.css` dla wszystkich), znaku BeyondWine, a druga restauracja wymaga albo zmiany danych demo, albo zwykłego wdrożenia restauracji poleceniami operatora.

## Cel i zakres
1. **Restauracja jako prawdziwy tenant, nie dane demo:** Il Padrino zakładane tak jak każda restauracja klienta: `restaurant:create` (slug `il-padrino`), konto właściciela z prywatnym hasłem (nie publicznym jak w demo), import menu i karty win z plików CSV przez panel (A-import) z podglądem, przegląd par przez sommeliera i publikacja. Adres gościa: `PUBLIC_BASE_URL/r/il-padrino`.
2. **Motyw strony gościa per restauracja:** kolor akcentu, kolor tła nagłówka i krój nagłówków wybierane z małej, zamkniętej listy, zapisane przy restauracji. Układ, typografia treści i komponenty zostają nasze.
3. **Znak BeyondWine:** mały napis „BeyondWine” w stopce strony gościa i panelu (np. „Wine Match · BeyondWine”).

**Poza zakresem:** edycja motywu przez restaurację w panelu (ustawia operator); własne logo i zdjęcia restauracji (prawa autorskie, decyzja Q1); napoje inne niż wino (piwo, alkohole, koktajle, kawa: silnik dobiera tylko wino); zamówienia online; zmiana danych demo Halki.

## Dane (zebrane 2026-12-04 z il-padrino.pl, strony `/menu/?menuID=144`, `163`, `53716`)
- `menu.csv`: **51 dań** (Starters 14: antipasti, zupy, sałatki, bulion z gęsiny; Mains 33: pasta i risotto, secondi, pizza, dania z gęsiny; Desserts 4). Ceny w PLN jak na stronie; przy pozycjach „48 (al parmigiano +35 zł)” zapisana cena podstawowa. Opisy przepisane ze strony, alergeny pominięte (system ich nie obsługuje, E18).
- `wines.csv`: **19 win** (musujące 5, białe 7, czerwone 7) z ceną kieliszka 15 cl i butelki 75 cl; wino domu (bez nazwy i szczepu), wina bezalkoholowe i alkohole poza winem pominięte. Rocznika strona nie podaje. Dwie pozycje mają tę samą nazwę „Il Padrino Edizione Limitata” (biała i czerwona): import odróżni je tylko po stylu i szczepie, co sprawdza AC3. Literówki ze strony („Trebbianoe”) poprawić przy imporcie w podglądzie.
- Styl strony restauracji (z CSS motywu): akcent `#6c9bae` (przygaszony błękit), ciemny `#373a44` / `#2b2e38`, nagłówki szeryfowe kursywą (Merriweather Italic). To wejście do motywu w R4, nie kopia strony.

## Wymagania
- **R1 (tenant)** Restauracja `il-padrino` istnieje w bazie produkcyjnej tylko przez `restaurant:create`; właściciel ma konto z hasłem min. 12 znaków ustawionym przez właściciela produktu (nie w repozytorium, nie w czacie). Żadnych zmian w danych demo ani w seederze.
- **R2 (menu i karta)** Menu i karta wchodzą przez zwykły import z podglądem (`POST /imports/menu`, `POST /imports/wines`), z plików z tej specyfikacji; wynik zatwierdza osoba z `import.manage`. Silnik proponuje pary; przed publikacją sommelier (albo właściciel w tej roli) przegląda co najmniej po jednej parze do każdego dania głównego.
- **R3 (izolacja)** Il Padrino i Halka nie widzą swoich danych nawzajem: obowiązują istniejące testy granic (`access-boundaries-*`); nowy test nie jest potrzebny, bo nie powstaje nowa trasa ani uprawnienie.
- **R4 (motyw)** `restaurant.theme` (jsonb, nullable; migracja z `down`): `accent` i `header` jako kolory z listy dozwolonej w `core` (walidacja Zod `strictObject`, kontrast tekstu co najmniej 4,5:1 sprawdzany w teście), `headingFont` z listy `{default, serif-italic}`. Strona gościa ustawia zmienne CSS z motywu na swoim korzeniu; brak motywu = obecny wygląd bit w bit. Krój `serif-italic` to lokalny `@fontsource-variable/merriweather` (nowa zależność, §1.1: wydanie sprzed co najmniej 14 dni, bez CDN). Motyw ustawia operator poleceniem `restaurant:theme -- --slug … --accent … --header … --heading-font …` (nowy skrypt w `packages/db/scripts/`, wyjątek operatora z §1.3).
- **R5 (BeyondWine)** Stopka strony gościa i panelu pokazuje mały napis „BeyondWine” (tekst, bez logo; kolor drugorzędny, nie konkuruje z marką restauracji). W interfejsie gościa bez słowa „AI” (§7).
- **R6 (prawda o danych)** Strona Il Padrino w trybie pokazu ma widoczny dopisek „Pokaz przygotowany przez BeyondWine, menu ze strony restauracji z {data}” i `noindex`, dopóki restauracja nie potwierdzi współpracy (Q1).

## Kryteria akceptacji
- [ ] **AC1 (R1)** `restaurant:create` dla `il-padrino` kończy się kodem 0; logowanie właściciela do panelu działa; konto demo Halki nie widzi Il Padrino (403 na `/admin/il-padrino`). *Smoke `npm run smoke -- <adres> il-padrino` plus ręczne logowanie.*
- [ ] **AC2 (R2)** Import `menu.csv`: 51 wierszy w podglądzie, 0 odrzuconych, po zatwierdzeniu 51 dań w szkicu. *Ekran importu, liczby w logu przebiegu.*
- [ ] **AC3 (R2)** Import `wines.csv`: 19 win, obie „Il Padrino Edizione Limitata” jako osobne pozycje (białe i czerwone). *Ekran importu.*
- [ ] **AC4 (R2)** Po publikacji `/r/il-padrino` pokazuje wszystkie kategorie i dla każdego dania głównego co najmniej jedną propozycję wina z karty Il Padrino; dla dań z parą zatwierdzoną przez sommeliera etykieta „Para sommeliera”. *Ręczne sprawdzenie, zrzuty 390 i 1440 px.*
- [ ] **AC5 (R4)** Restauracja bez motywu renderuje się identycznie jak przed zmianą (porównanie HTML strony Halki przed i po po `normalise`); z motywem Il Padrino zmienne CSS są ustawione, kontrast tekstu na akcencie i nagłówku ≥ 4,5:1 (test jednostkowy listy kolorów). *Unit + e2e strony gościa.*
- [ ] **AC6 (R4)** Schemat motywu odrzuca nieznane pole i kolor spoza listy (422 przy poleceniu operatora, kod 1). Migracja up/down/up, `schema:check` zgodne. *Unit, `migrations-roundtrip`.*
- [ ] **AC7 (R5)** Napis „BeyondWine” jest w stopce strony gościa i panelu; brak zasobów z zewnątrz (fonty lokalne). *E2E, `check:design`.*
- [ ] **AC8 (R6)** Strona Il Padrino ma dopisek o pokazie i `<meta name="robots" content="noindex">` do czasu zmiany flagi przez operatora. *E2E.*
- [ ] **AC9 (weryfikacja)** `npm run lint`, `typecheck`, `test`, `test:db`, `build`, `check:context`, `check:qa`; 390 i 1440 px bez poziomego przewijania i błędów konsoli; `docs/DESIGN_SYSTEM.md`, `docs/DATA_MODEL.md`, `.ai/docs/commands.md` zaktualizowane.

## Projekt rozwiązania
1. **PR1 (kod, motyw i znak):** `core`: typ i walidator `RestaurantTheme`, lista kolorów z testem kontrastu; `db`: kolumna `restaurant.theme`, migracja, skrypt `restaurant:theme`; `app`: zmienne CSS na korzeniu strony gościa, `@fontsource-variable/merriweather`, stopka z „BeyondWine” (gość i panel), flaga pokazu (`restaurant.showcaseNote` albo pole w motywie) z dopiskiem i `noindex`; testy, `docs/`. Ryzyko: `risk-high` (migracja, widok gościa), review przed scaleniem.
2. **Krok operatora (bez kodu, po PR1 na produkcji):** `restaurant:create` i `restaurant:theme` na bazie produkcyjnej. Wymaga `DATABASE_URL` produkcji, którego sesja agenta nie ma (sekret „Sensitive” w Vercelu): wykonuje właściciel lokalnie albo przez ręczny workflow z sekretem w środowisku GitHub (osobny PR pod CODEOWNERS, jak `Demo database`). Hasło właściciela Il Padrino przez `USER_PASSWORD`, nigdy w czacie.
3. **Krok w panelu:** import obu CSV, przegląd par, publikacja; zrzuty do logu.

## Ryzyka i otwarte pytania
- **Q1 (zgoda restauracji, decyzja właściciela produktu)** Il Padrino to prawdziwa firma. Publiczna strona z jej nazwą, menu i cenami bez jej wiedzy może wprowadzać gości w błąd i narusza jej prawa do treści i marki. Propozycja: do czasu zgody strona tylko z dopiskiem pokazu i `noindex` (R6), bez logo i zdjęć; po zgodzie dopisek zdejmuje operator. Alternatywa: ochrona hasłem (Vercel Deployment Protection) zamiast publicznego adresu.
- **Q2** Czy motyw ma być w ogóle per restauracja (R4, zmiana modelu danych), czy wystarczy pokaz na naszym motywie z nazwą restauracji? Propozycja: R4, bo to podstawa dla kolejnych klientów.
- **Q3** BeyondWine to nazwa firmy, a produkt to Wine Match: czy stopka „Wine Match · BeyondWine”, czy tylko „BeyondWine”? Propozycja: „Wine Match by BeyondWine”.
- **Q4** Ceny i menu ze strony mogą być nieaktualne (strona pokazuje menu sezonowe z gęsiną); dopisek z datą (R6) to mówi.
- **Ryzyko:** dobór kolorów z cudzej strony może dać słaby kontrast na naszych komponentach; AC5 wymaga testu kontrastu.

## Realizacja
(Uzupełnia agent po implementacji.)
