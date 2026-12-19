# Użytkownicy systemu i ich potrzeby

## Przegląd ról i uprawnień

> **Kolumna System Admin jest wdrażana fazami (E14, `2026-11-04-platform-admin-and-multi-venue`).** Od F1 jest fundament: flaga konta `is_staff` (nadaje i zdejmuje wyłącznie operator: `npm run platform:grant-staff` / `platform:revoke-staff`, z wpisem w dzienniku `audit_log`), osobne uprawnienia `platform.view`, `platform.restaurants.manage`, `platform.organizations.manage`, `platform.audit.view` (`canPlatform` / `authorizePlatform`; tabela ról lokalu ich nie zna, a staff nie dostaje przez nie dostępu do panelu żadnego lokalu) i logowanie konta staff bez członkostwa w lokalu. Panelu platformy (`/admin/platform`) jeszcze nie ma (F2); restauracje zakłada i konta tworzy operator (`npm run restaurant:create`, `npm run user:create`, `npm run user:invite`); „✓” w tej kolumnie opisuje zamierzony stan docelowy.
>
> **Lokal wstrzymany (`paused`) lub zarchiwizowany (`archived`), od E14 F1:** gość na każdej stronie `/r/{slug}/…` (także kelner G9/G11) widzi wyłącznie neutralną stronę G15 z nazwą restauracji, publiczne API odpowiada 403 `restaurant_unavailable`; personel nadal się loguje, ale cały panel i API tego lokalu (odczyt też) odpowiadają 403 `restaurant_suspended` z ekranem „Konto wstrzymane”. Osoba spoza lokalu dostaje zwykłe 403 bez informacji o statusie.

| Uprawnienie | Guest | Waiter | Sommelier / Wine Director | Owner / GM | System Admin |
|---|:-:|:-:|:-:|:-:|:-:|
| Przeglądanie menu i rekomendacji | ✓ | ✓ | ✓ | ✓ | ✓ |
| Lookup pairingów dla kelnera | – | ✓ | ✓ | ✓ | ✓ |
| Logowanie do panelu | – | – (MVP) | ✓ | ✓ | ✓ |
| Dashboard i KPI | – | – | ✓ | ✓ | ✓ |
| Edycja menu i profili dań | – | – | ✓ | ✓ | ✓ |
| Edycja karty win, cen, dostępności | – | – | ✓ | ✓ | ✓ |
| Zatwierdzanie / odrzucanie pairingów | – | – | ✓ | – (podgląd) | ✓ (w imieniu, z logiem) |
| Role, kolejność i notatki pairingów | – | – | ✓ | – | ✓ |
| Import danych | – | – | ✓ | ✓ | ✓ |
| Publikacja | – | – | ✓ | ✓ | ✓ |
| „Wybór restauracji”: podgląd zbioru i symulatora | – | – | ✓ | ✓ | ✓ |
| „Wybór restauracji”: zmiana zbioru (`picks.edit`) | – | – | – | ✓ | ✓ |
| „Raport wyników”: odczyt (`proof.view`) i ustawienie dnia uruchomienia (`proof.manage`) | – | – | – | ✓ | ✓ |
| Ustawienia restauracji, QR, link | – | – | – | ✓ | ✓ |
| Zarządzanie użytkownikami lokalu | – | – | – | ✓ | ✓ |
| Tworzenie restauracji, plany, wsparcie | – | – | – | – | ✓ |

**Zaproszenia (E12 F2, 2026-11-06):** owner i manager (`team.manage`) zapraszają przez jednorazowy link ważny 72 h (w A15): owner na każdą rolę z `owner`, `manager`, `sommelier`; manager tylko `sommelier`; roli `waiter` zaproszenie nie ma (kelnera założy owner/GM bez linku, F5). Manager nie cofa zaproszenia, którego nie mógłby wystawić. Zaproszenie umiera z dostępem zapraszającego (dezaktywacja albo zmiana roli odbierająca prawo do tej roli). Osoba z kontem musi być zalogowana i dostaje tylko członkostwo; hasło się nie zmienia.

**Zespół (E12 F1, 2026-11-05):** nowe uprawnienia w tej samej tabeli: `team.manage` i `audit.view` (owner i manager), `staff.lookup` (wszystkie cztery role; wstęp do widoku kelnera w trybie PIN, F5). Ekran **A15 Zespół** (`/admin/{slug}/team`): lista osób z rolą i statusem, zmiana roli, odebranie i przywrócenie dostępu (dezaktywacja zamiast usuwania, osoba i jej ślad zostają). Hierarchia (serwis, nie macierz): nikt nie zmienia własnej roli ani nie dezaktywuje siebie; tylko owner zmienia właściciela i innego managera (zmiana roli, dezaktywacja, reaktywacja) i nadaje `owner` / `manager`; manager zarządza tylko rolami `sommelier` i `waiter` (rozstrzygnięte 2026-11-05: najmniejsze uprawnienia, odzyskiwanie przez właściciela); lokal zawsze ma co najmniej jednego aktywnego właściciela. Zaproszenia, PIN kelnera, konto i dziennik zdarzeń: kolejne fazy E12.

**Edycja profili (E13 F2, 2026-11-17):** uprawnienie `profiles.edit` mają Owner, General Manager i Sommelier (Waiter nie loguje się do panelu). Profil zapisany jako szkic albo potwierdzony; każda zmiana trafia do dziennika `profile_edit` z autorem. Goście widzą zmianę po publikacji (`publish`).

**Edycja pól dania i wina (E13 C1, 2026-11-17):** uprawnienie `catalog.edit` (nazwa, opis, kategoria i cena dania; producent, nazwa, rocznik, region, kraj, nota, numer na karcie, ceny i „Na kieliszki” wina) mają Owner, General Manager i Sommelier; Waiter nie loguje się do panelu. Zmiana nazwy dania albo producenta, nazwy lub rocznika wina, które mają pary sommeliera, wymaga potwierdzenia w formularzu i zostaje w „Do przeglądu” (decyzja właściciela 2026-11-17: ta sama zasada dla wszystkich z `catalog.edit`). Linia „Ostatnia zmiana” pokazuje nazwisko autora tylko rolom z `audit.view` (Owner, General Manager), pozostałym samą datę. Ukrycie i przywrócenie dania (C2, 2026-11-22) oraz ręczne dodanie dania i wina (C3, A32) to też `catalog.edit`; dostępność wina zostaje przy `wines.toggle`.

**Raport wyników (spec `2026-11-18-owner-proof-report`, R10):** uprawnienia `proof.view` (odczyt raportu) i `proof.manage` (dopisanie dnia uruchomienia) mają tylko Owner i General Manager. Sommelier nie ma dostępu (ma interes w wyniku i nie ustawia bazy; decyzja właściciela 2026-11-18); zwróć uwagę, że Sommelier ma `import.manage` i może zastąpić rachunki, z których raport liczy bazę, dlatego raport pokazuje „Dane POS do dnia … i ostatni import”. Waiter nie loguje się do panelu. Serwis `ProofReportService` sprawdza rolę przy zapisie jeszcze raz; strona, akcja i trasa (kolejne kroki) sprawdzają same.

**Wybór restauracji (spec `2026-11-18-restaurant-picks`, PR1b i PR3):** nowe uprawnienie `picks.edit` mają tylko Owner i General Manager; Sommelier widzi zbiór i symulator przez `panel.view`, ale nie zmienia zbioru (odmowa 403 na `PUT /wines/{id}/pick`, a na ekranie A27 kontrolki są wyłączone z komunikatem „View only”, a sfałszowany POST akcji `setRestaurantPick` dostaje `forbidden`), a Waiter nie loguje się do panelu. Każda zmiana zbioru trafia do dziennika `pick_edit` z autorem; goście widzą ją po publikacji, którą może wykonać także Sommelier. Nie ma ścieżki od dostawcy: wybór ustawia wyłącznie uwierzytelniony członek tej restauracji z `picks.edit`.

**Stan implementacji (Faza 4):** uprawnienia z tej macierzy są w kodzie (`core/src/auth/permissions.ts`) i egzekwowane przez layout panelu, akcje serwerowe i API. Dochodzą uprawnienia `import.manage` (Sommelier, GM, Owner) i `restaurant.edit` (tylko GM i Owner: dane restauracji i slug). Owner i General Manager mają te same uprawnienia; „Zatwierdzanie / odrzucanie pairingów” i „Role, kolejność i notatki” ma tylko Sommelier. Rola System Administrator, zarządzanie użytkownikami w UI i ustawienia restauracji / QR (Faza 5) nie są jeszcze zaimplementowane; konta tworzy polecenie `npm run user:create`, a pierwszą restaurację z jej właścicielem (rola `owner`, tylko ta restauracja) polecenie operatora `npm run restaurant:create` (spec E05-S01; tworzenie restauracji w UI przez System Administratora jest odłożone). Właściciel założony tym poleceniem ma dostęp wyłącznie do własnej restauracji: panel i API innej zwracają 403.

W MVP kelner korzysta z publicznych widoków `/r/{slug}/staff` (jedno danie, G9) i `/r/{slug}/staff/table` (cały stolik, G11), bez logowania (te same dane, które widzi gość). Na G9 kelner może też oznaczyć kod polecenia gościa jako „Zamówione” i cofnąć to (spec `2026-10-16-recommendation-code` F2, Q8: publicznie, tylko dzisiejsze kody tej restauracji, autor zapisany jako `staff_view`). Później: tryb kelnera po zalogowaniu PIN-em, z historią podpowiedzi.

Zasada podziału: **Owner / GM odpowiada za biznes, Sommelier za treść programu winnego.** GM widzi pairingi, ale ich nie zatwierdza — dzięki temu etykieta „Sommelier’s pairing” / „Para sommeliera” zawsze oznacza decyzję sommeliera.

---

## Restaurant Owner / General Manager

**Kim jest:** odpowiada za wynik finansowy lokalu. Podejmuje decyzję o zakupie, nie zna się na winie w szczegółach.

**Kontekst:** biuro lub laptop, przegląd raz w tygodniu, raport miesięczny dla właścicieli.

**Potrzeby:**
- zobaczyć w jednej liczbie, czy produkt działa (Wine Attach Rate przed i po),
- rozumieć przychód z wina per gość i per stolik, średnią butelkę i kieliszek,
- szybko wdrożyć produkt bez angażowania IT (CSV/PDF zamiast integracji),
- wydrukować QR kody i zmienić link,
- mieć pewność, że gość nie zobaczy wina, którego nie ma.

**Frustracje:** narzędzia, które wymagają integracji z POS przed pierwszą wartością; dashboardy pełne próżnych metryk.

**Kluczowe ekrany:** Dashboard, Setup checklist, Publish, QR code.

---

## Sommelier / Wine Director

**Kim jest:** właściciel programu winnego. Buduje kartę, negocjuje z importerami, szkoli zespół. Jego reputacja zależy od jakości rekomendacji.

**Kontekst:** laptop przed serwisem lub rano; krótkie zmiany w ciągu dnia (wino się skończyło, nowy rocznik).

**Potrzeby:**
- pełna kontrola nad tym, co widzi gość: zatwierdzić, zmienić, odrzucić, ustawić kolejność,
- oznaczyć Primary Recommendation, Alternative, Best Value,
- dopisać własne zdanie „dlaczego” zamiast tekstu generycznego,
- szybko przejrzeć propozycje systemu (kolejka review, „approve all” dla dania),
- zmienić dostępność wina (sold out) jednym kliknięciem,
- widzieć, które pairingi faktycznie sprzedają wino,
- rozumieć, dlaczego system coś zaproponował (czynniki reguł).

**Obawy:** że system „zastąpi” go albo podpisze się jego nazwiskiem pod czymś, czego nie zatwierdził.

**Odpowiedź produktu:** etykieta sommeliera tylko po zatwierdzeniu; przełącznik „Fill empty places with engine picks” pozwala całkowicie wyłączyć niezatwierdzone propozycje.

**Kluczowe ekrany:** Pairings, Review queue, Menu → Dish details, Wine list → Wine details, Import, Publish.

---

## Kelner

**Kim jest:** obsługuje stolik, często bez wykształcenia sommelierskiego; rotacja zespołu.

**Kontekst:** sala, telefon służbowy lub prywatny, 10–20 sekund na sprawdzenie.

**Potrzeby:**
- wybrać danie i od razu zobaczyć 3–4 wina w kolejności sommeliera,
- filtrować po tym, co powiedział gość (kieliszek, kolor, budżet),
- numer pozycji z karty (list no.) — żeby szybko znaleźć butelkę,
- gotowe zdanie do powiedzenia gościowi,
- przy stoliku na kilka osób: jedna butelka do wszystkich dań i uczciwe „pasuje do n z m, słabiej do …” (G11, zakładka w telefonie; 5 dotknięć dla 4 dań).

**Czego nie robimy:** nie przedstawiamy kelnera jako sommeliera i nie budujemy modułu szkoleniowego. Odznaki mówią „Sommelier’s pairing · first choice”, a nie „moja rekomendacja”.

**Kluczowy ekran:** Staff lookup (`/r/{slug}/staff`).

---

## Gość restauracji

**Kim jest:** każdy, od osoby, która nie pije wina na co dzień, po konesera ciekawego, co poleca dom.

**Kontekst:** stolik, telefon, oświetlenie wieczorne, rozmowa przy stole. Zero cierpliwości do rejestracji.

**Potrzeby:**
- znaleźć wino do konkretnego dania w kilku dotknięciach,
- zobaczyć cenę od razu, z rozróżnieniem kieliszek / butelka,
- ustawić budżet bez niezręczności,
- dobrać jedną butelkę dla całego stolika,
- krótkie wyjaśnienie zwykłym językiem,
- pokazać wybór kelnerowi zamiast wymawiać „Savigny-lès-Beaune”.

**Obawy:** że zostanie „naciągnięty” na droższe wino; że wybierze źle.

**Odpowiedź produktu:** filtr budżetu jako twardy limit, oznaczenie Best value, widoczna cena kieliszka, uczciwy procent dopasowania.

**Kluczowe ekrany:** Landing, Dish list, Dish details, Wine recommendations, Filters, Wine details, Confirmation, Whole table, Best wine for your table.

---

## System Administrator (zespół Wine Match)

**Kim jest:** pracownik Wine Match odpowiedzialny za onboarding, wsparcie i jakość danych.

**Potrzeby:**
- utworzyć restaurację, plan, slug, pierwsze konta,
- pomóc przy imporcie trudnej karty (PDF ze skanu),
- podejrzeć panel restauracji w trybie read-only (impersonacja z logiem audytowym),
- zarządzać globalną bazą profili win (ten sam rocznik w wielu lokalach),
- monitorować jakość silnika (rozkład wyników, odrzucenia przez sommelierów),
- wdrażać nowe wersje reguł silnika z możliwością rollbacku.

**Ekrany:** poza zakresem mockupów MVP (backoffice wewnętrzny). Endpointy: `/admin/*` w [API_SPECIFICATION.md](API_SPECIFICATION.md).
