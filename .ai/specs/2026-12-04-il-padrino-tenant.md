---
status: in-progress
created: 2026-12-04
owner: Filip Niedziela
related: [.ai/specs/research/2026-12-04-il-padrino/menu.csv, .ai/specs/research/2026-12-04-il-padrino/wines.csv, docs/DEPLOYMENT.md (§17, Vercel), .ai/docs/commands.md (restaurant:create, user:create), docs/DESIGN_SYSTEM.md, .ai/runs/2026-12-04-il-padrino-spec.md]
superseded_by:
author_model: not recorded
reviewed_by: niezależny pod-agent (świeży kontekst), 2026-12-04
review_independence: different-session   # pod-agent tego samego modelu ze świeżym kontekstem, uruchomiony z sesji autora
---

# Restauracja Il Padrino obok Halki: osobne konto, jej menu, motyw strony gościa i znak BeyondWine

## Problem
Wdrożenie pokazuje jedną restaurację, Halkę, której dane są **wymyślone** (`packages/core/src/demo/halka.ts`). Właściciel chce pokazać produkt na prawdziwej restauracji: Il Padrino (Poznań, kuchnia włoska, https://il-padrino.pl/), pod osobnym adresem, z osobnym kontem, z pełnym menu tej restauracji i stroną gościa dopasowaną do jej stylu, ale w stylu Wine Match. Do tego mały znak marki **BeyondWine** jako marki firmy.

Dziś nie ma: motywu strony gościa per restauracja (jeden `guest.css` dla wszystkich), znaku BeyondWine, a druga restauracja wymaga albo zmiany danych demo, albo zwykłego wdrożenia restauracji poleceniami operatora.

## Cel i zakres
1. **Restauracja jako prawdziwy tenant, nie dane demo:** Il Padrino zakładane tak jak każda restauracja klienta: `restaurant:create` (slug `il-padrino`), konto właściciela z prywatnym hasłem (nie publicznym jak w demo), import menu i karty win z plików CSV przez panel (A-import) z podglądem, przegląd par przez sommeliera i publikacja. Adres gościa: `PUBLIC_BASE_URL/r/il-padrino`.
2. **Motyw strony gościa per restauracja:** kolor akcentu, kolor tła nagłówka i krój nagłówków wybierane z małej, zamkniętej listy, zapisane przy restauracji. Układ, typografia treści i komponenty zostają nasze.
3. **Znak BeyondWine:** mały napis „BeyondWine” w stopce strony gościa i panelu; na stronie restauracji w trybie demo napis „DEMO · BeyondWine” (decyzja właściciela 2026-12-04).

**Poza zakresem:** edycja motywu przez restaurację w panelu (ustawia operator); własne logo i zdjęcia restauracji (prawa autorskie, decyzja Q1); napoje inne niż wino (piwo, alkohole, koktajle, kawa: silnik dobiera tylko wino); zamówienia online; zmiana danych demo Halki.

## Dane (zebrane 2026-12-04 z il-padrino.pl, strony `/menu/?menuID=144`, `163`, `53716`)
- `menu.csv`: **51 dań** (Starters 14: antipasti, zupy, sałatki, bulion z gęsiny; Mains 33: pasta i risotto, secondi, pizza, dania z gęsiny; Desserts 4). Ceny w PLN jak na stronie; przy pozycjach „48 (al parmigiano +35 zł)” zapisana cena podstawowa. Opisy przepisane ze strony, alergeny pominięte (system ich nie obsługuje, E18).
- `wines.csv`: **19 win** (musujące 5, białe 7, czerwone 7) z ceną kieliszka 15 cl i butelki 75 cl, osobne kolumny `region` i `country`; wino domu (bez nazwy i szczepu), wina bezalkoholowe i alkohole poza winem pominięte. Rocznika strona nie podaje (import: ostrzeżenie, NV). Strona nie podaje też producenta większości win, a import wymaga go (`validate.ts`, `producer_missing`): producenta wpisano tylko tam, gdzie wynika z nazwy (Reguta, Bodegas Manzanos, Johnson Estate, Aresan, Antigal, Mumm, Bocelli), pozostałe mają tymczasowo „Il Padrino (selekcja)” do potwierdzenia z restauracją. Klucz duplikatu to `producer|name|vintage`, więc dwie „Il Padrino Edizione Limitata” nazwano „… Bianco” i „… Rosso”. Literówki ze strony poprawione w pliku („Trebbianoe” → Trebbiano di Lugana, „Malborough” → Marlborough).
- Sprawdzone prawdziwym importerem (`mapTable` + `buildRows`, 2026-12-04): menu 51 wierszy, 0 błędów; wina 19 wierszy, 0 błędów, ostrzeżenia tylko `vintage_missing` i `grape_missing` (Mumm).
- Styl strony restauracji (z CSS motywu): akcent `#6c9bae` (przygaszony błękit), ciemny `#373a44` / `#2b2e38`, nagłówki szeryfowe kursywą (Merriweather Italic). To wejście do motywu w R4, nie kopia strony.

## Wymagania
- **R1 (tenant)** Restauracja `il-padrino` istnieje w bazie produkcyjnej tylko przez `restaurant:create`; właściciel ma konto z hasłem min. 12 znaków ustawionym przez właściciela produktu (nie w repozytorium, nie w czacie). Żadnych zmian w danych demo ani w seederze.
- **R2 (menu i karta)** Menu i karta wchodzą przez zwykły import z podglądem (`POST /imports/menu`, `POST /imports/wines`), z plików z tej specyfikacji; wynik zatwierdza osoba z `import.manage`. Silnik proponuje pary; przed publikacją sommelier (albo właściciel w tej roli) przegląda co najmniej po jednej parze do każdego dania głównego.
- **R3 (izolacja)** Il Padrino i Halka nie widzą swoich danych nawzajem: obowiązują istniejące testy granic (`access-boundaries-*`); nowy test nie jest potrzebny, bo nie powstaje nowa trasa ani uprawnienie.
- **R4 (motyw)** Motyw w istniejącym polu `restaurant.settings` (json, `restaurant.ts`) pod kluczem `theme`, bez nowej kolumny; typ `RestaurantTheme` w domenowym `Restaurant` (`core/src/domain/types.ts`), port, adaptery w pamięci i PostgreSQL oraz przypadek w `repositoryContract` (§1.3). Pola: `accent` i `header` jako nazwy kolorów z listy dozwolonej w `core` (Zod `strictObject`), `headingFont` z `{default, serif-italic}`, `showcaseNote` (data pobrania menu albo brak). Lista kolorów zawiera tylko warianty z kontrastem co najmniej 4,5:1 wobec tekstu, z którym występują (np. przyciemniony błękit zamiast `#6c9bae`, który z białym tekstem ma ok. 3:1); test w `core` sprawdza każdy kolor listy, bo `check:design` widzi tylko statyczny `guest.css`. Motyw czyta nowy `(guest)/r/[slug]/layout.tsx`: ustawia zmienne CSS na swoim kontenerze i `generateViewport` (`themeColor` z motywu, dziś stałe `#3b0f1c` w `(guest)/layout.tsx`). Krój `serif-italic` to kursywa już używanego lokalnego Bodoni Moda (`docs/DESIGN_SYSTEM.md`), bez nowej zależności. Motyw ustawia operator poleceniem `restaurant:theme -- --slug … --accent … --header … --heading-font … [--showcase-note YYYY-MM-DD | --no-showcase-note]` (nowy skrypt w `packages/db/scripts/`, wpis w `package.json`, test jak dla `restaurant-bootstrap`; wyjątek operatora z §1.3).
- **R5 (BeyondWine)** Stopka strony gościa i panelu pokazuje mały napis „BeyondWine” (tekst, bez logo; kolor drugorzędny z kontrastem co najmniej 4,5:1, nie konkuruje z marką restauracji). W interfejsie gościa bez słowa „AI” (§7).
- **R6 (demo)** Gdy `theme.showcaseNote` jest ustawione (tryb demo), stopka strony gościa tej restauracji pokazuje „DEMO · BeyondWine” zamiast „BeyondWine” (ten sam tekst w PL i EN, w słowniku), a `generateMetadata` na poziomie sluga zwraca `robots: { index: false, follow: false }`, niezależnie od globalnego `showcaseMode`. Tryb demo zdejmuje operator (`--no-showcase-note`) po zgodzie restauracji.
- **R7 (język treści)** Przed importem właściciel ustawia w Setup język treści na PL (`contentLocale`, domyślnie `en`), bo menu jest po polsku.

## Kryteria akceptacji
- [ ] **AC1 (R1)** `restaurant:create` dla `il-padrino` kończy się kodem 0 (restauracja w stanie `onboarding`); logowanie właściciela do panelu działa; konto demo Halki dostaje 403 na `/admin/il-padrino` (krok ręczny na produkcji; izolację w kodzie pokrywają istniejące testy `access-boundaries-*`). Przed publikacją `/r/il-padrino` nie pokazuje menu. *Ręczne logowanie, zapis w logu.*
- [ ] **AC2 (R2)** Import `menu.csv`: 51 wierszy w podglądzie, 0 błędów, po zatwierdzeniu 51 dań w szkicu. *Ekran importu, liczby w logu przebiegu.*
- [ ] **AC3 (R2)** Import `wines.csv`: 19 wierszy, 0 błędów, 0 duplikatów; „Il Padrino Edizione Limitata Bianco” i „… Rosso” jako osobne wina. *Ekran importu.*
- [ ] **AC4 (R2)** Po publikacji `/r/il-padrino` pokazuje wszystkie kategorie i dla każdego dania głównego co najmniej jedną propozycję wina z karty Il Padrino; dla dań z parą zatwierdzoną przez sommeliera etykieta „Para sommeliera”. *Ręczne sprawdzenie, zrzuty 390 i 1440 px.*
- [ ] **AC5 (R4)** Restauracja bez motywu: kontener strony nie ma atrybutu `style` ani atrybutów motywu, `guest.css` bez zmian, a HTML strony Halki po normalizacji z `tests/e2e/guest-compare.ts` (z pominięciem stopki z R5) jest taki sam jak przed zmianą. Z motywem Il Padrino zmienne CSS i `themeColor` pochodzą z motywu. Test w `core` sprawdza kontrast ≥ 4,5:1 dla każdego koloru listy. *Unit + e2e strony gościa.*
- [x] **AC6 (R4)** Schemat motywu odrzuca nieznane pole i kolor spoza listy: `restaurant:theme` kończy się kodem 1, komunikat wskazuje pole, w bazie nic się nie zmienia (skrót tabeli `restaurant` przed i po). Kontrakt repozytorium przechodzi w pamięci i na PostgreSQL. *Unit, `test:db`.*
- [x] **AC7 (R5)** Napis „BeyondWine” jest w stopce strony gościa i panelu restauracji bez trybu demo; brak zasobów z zewnątrz (fonty lokalne). *E2E, `check:design`.*
- [x] **AC8 (R6)** W trybie demo stopka strony gościa Il Padrino ma „DEMO · BeyondWine” (PL i EN) oraz `<meta name="robots" content="noindex, nofollow">`; po `--no-showcase-note` jest „BeyondWine” i nie ma meta (chyba że globalny `showcaseMode`). *E2E.*
- [ ] **AC9 (weryfikacja)** `npm run lint`, `typecheck`, `test`, `test:db`, `build`, `check:context`, `check:qa`; 390 i 1440 px bez poziomego przewijania i błędów konsoli; `docs/DESIGN_SYSTEM.md`, `docs/DATA_MODEL.md`, `.ai/docs/commands.md` zaktualizowane.

## Projekt rozwiązania
1. **PR1 (kod, motyw i znak):** `core`: typ i walidator `RestaurantTheme`, lista kolorów z testem kontrastu; `db`: kolumna `restaurant.theme`, migracja, skrypt `restaurant:theme`; `app`: `(guest)/r/[slug]/layout.tsx` ze zmiennymi CSS i `generateViewport`, kursywa Bodoni w nagłówkach przy `serif-italic`, stopka z „BeyondWine” (gość i panel), dopisek pokazu i `generateMetadata` z `noindex` przy `showcaseNote`, teksty PL/EN w słowniku; testy, `docs/`. Bez migracji (pole `settings` już istnieje), ale zmiana portu: `test:db`. Ryzyko: `risk-high` (migracja, widok gościa), review przed scaleniem.
2. **Krok operatora (bez kodu, po PR1 na produkcji):** `restaurant:create` i `restaurant:theme` na bazie produkcyjnej. Wymaga `DATABASE_URL` produkcji, którego sesja agenta nie ma (sekret „Sensitive” w Vercelu): wykonuje właściciel lokalnie albo przez ręczny workflow z sekretem w środowisku GitHub (osobny PR pod CODEOWNERS, jak `Demo database`). Hasło właściciela Il Padrino przez `USER_PASSWORD`, nigdy w czacie.
3. **Krok w panelu:** import obu CSV, przegląd par, publikacja; zrzuty do logu.

## Ryzyka i otwarte pytania
- **Q1 (rozstrzygnięte 2026-12-04, właściciel)** Strona Il Padrino to demo dla restauracji, żeby uzyskać jej zgodę: publiczny adres, oznaczenie „DEMO · BeyondWine” (R6), `noindex`, bez logo i zdjęć restauracji. Po zgodzie operator zdejmuje tryb demo; bez zgody restaurację się wyłącza.
- **Q2 (rozstrzygnięte 2026-12-04)** Motyw per restauracja (R4): właściciel chce strony dopasowanej do restauracji w stylu Wine Match.
- **Q3 (rozstrzygnięte 2026-12-04, właściciel)** Stopka: „BeyondWine”, a w trybie demo „DEMO · BeyondWine”.
- **Q4** Ceny i menu ze strony mogą być nieaktualne (strona pokazuje menu sezonowe z gęsiną); dla demo to akceptowalne, przed zdjęciem trybu demo restauracja potwierdza menu i ceny.
- **Ryzyko:** dobór kolorów z cudzej strony może dać słaby kontrast na naszych komponentach; AC5 wymaga testu kontrastu.
- **Q5** Producenci „Il Padrino (selekcja)” (12 win) są tymczasowi; warto potwierdzić z restauracją przed publikacją, bo gość widzi producenta.

### Przegląd niezależny (pod-agent ze świeżym kontekstem, 2026-12-04)
Uwzględnione: 13 z 19 win odpadłoby na braku producenta (uzupełniono plik); dwie „Edizione Limitata” kolidowały na kluczu `producer|name|vintage` (zmieniono nazwy); AC5 sprzeczne z R5 (stopka wyłączona z porównania); brak miejsca na odczyt motywu (nowy layout sluga, port, kontrakt); nowa czcionka zbędna (Bodoni Moda ma kursywę); kontrast `#6c9bae` z białym ok. 3:1 (lista z wariantami przyciemnionymi, test w `core`); flaga pokazu zapisana jednoznacznie, z PL/EN i `generateMetadata`; AC6 bez „422” (kod wyjścia, skrót tabeli); AC1 ze stanem `onboarding`; język treści PL przed importem (R7); kolumna `country`; literówki poprawione w pliku.

## Realizacja
**PR1 (kod), 2026-12-04**, log `.ai/runs/2026-12-04-il-padrino-theme.md`. AC6–AC8 spełnione testami (unit `core` i `db`, kontrakt w pamięci i na PostgreSQL, e2e `restaurant-theme.e2e.test.ts`, scenariusze `restaurant-007`–`009`); AC1–AC4 to kroki operatora i panelu na produkcji (punkt 2 i 3 projektu), więc specyfikacja zostaje `in-progress` do ich wykonania.

Odstępstwa od projektu:
- Pole trybu demo to `theme.demoSince` (data pobrania menu), nie `showcaseNote`; tryb demo zdejmuje się, ustawiając ten sam motyw bez `--demo-since` (zamiast `--no-showcase-note`), a `--clear` usuwa cały motyw.
- Tekst demo to sam znak „DEMO · BeyondWine” w stopce (decyzja właściciela Q3), bez dłuższego dopisku z datą.
- `guest.css` ma jedną nową regułę (kursywa `.font-serif` tylko w kontenerze z `data-theme-heading="serif-italic"`) i import kursywy Bodoni; bez motywu strona renderuje się jak dotąd (e2e: brak atrybutów i właściwości motywu, ten sam `themeColor`), ale plik `guest.css` nie jest „bez zmian” dosłownie, jak mówiło AC5.
- Znak w panelu jest na dole bocznego paska (`AdminShell`), nie w osobnej stopce strony.
- Bez migracji: motyw leży w istniejącym `settings` (jsonb).
- AC5 nie odhaczone: porównania HTML Halki „przed i po” (`guest-compare.ts`) nie zautomatyzowano. Zamiast niego: e2e sprawdza brak atrybutów i właściwości motywu oraz ten sam `themeColor` bez motywu, test w `core` sprawdza, że `accent: wine` + `header: wine-deep` daje dokładnie tokeny `guest.css`, a przegląd niezależny stwierdził, że jedyne zmiany bez motywu to stopka z R5 i scoped reguła kursywy. Do decyzji właściciela: przyjąć tak albo dopisać porównanie.
- `guest-compare.ts` przenosi znacznik `theme-color` na koniec przed porównaniem: `generateViewport` w layoucie sluga ściga się z metadanymi i znacznik trafia przed albo za `<title>` (T-33 padało w ok. 1 na 10 odczytów); treść znacznika nadal jest porównywana.
- Wynik przeglądu kodu (pod-agent ze świeżym kontekstem): bez blokerów; poprawione: przypadkowy plik `.snapshot-shots.json`, jedno zapytanie na żądanie (`cache`), motyw spoza list czytany jako brak motywu, kolor tekstu zależny od akcentu (`accent: wine` = wygląd domyślny). Uwaga „brak znaku w panelu na wąskim ekranie” nie potwierdziła się: boczny pasek jest widoczny także na telefonie (nad treścią).
