# Model danych

Docelowa baza: PostgreSQL. Identyfikatory: UUID v7 (sortowalne w czasie). Wszystkie tabele restauracji mają `restaurant_id` (izolacja tenantów, Row Level Security). Kwoty jako `numeric(10,2)` w walucie restauracji. Znaczniki czasu `timestamptz`.

Typy domenowe: `packages/core/src/domain/types.ts`. Encje MikroORM: `packages/db/src/entities` (definiowane przez `defineEntity`), migracje: `packages/db/src/migrations`.

## Stan implementacji

| Encja | W bazie | Uwagi |
|---|---|---|
| Restaurant | tak | `wine_director` jako tekst do czasu wprowadzenia User / Membership; `settings` jako jsonb |
| Dish + DishProfile | tak | profil jako **embeddable**: kolumny `profile_*` w tabeli `dish` (relacja 1:1 zawsze ładowana razem z daniem) |
| Wine + WineProfile | tak | profil jako embeddable: kolumny `profile_*` w tabeli `wine` |
| Pairing | tak | unikalność (dish, wine), częściowy indeks unikalny „jeden Primary na danie”, `version` do blokady optymistycznej |
| SommelierDecision | tak | audyt, `actor` jako tekst do czasu wprowadzenia User; **bez klucza obcego** do pairingu (kolumna `pairing_id`), żeby historia przeżyła usunięcie pairingu; ma `restaurant_id`, `dish_id`, `wine_id` |
| PublishedVersion | tak | migawka w `snapshot` (jsonb, od 2026-11-16 `schema: 2`, od 2026-11-19 `schema: 3`): pary (approved / modified / rejected), tłumaczenia, profile smaku dań i win, skład karty (`menu.dishIds`); `number` unikalny w restauracji; goście czytają najnowszą przez `PublishedView` |
| RestaurantPick (`restaurant_pick`), PickEdit (`pick_edit`), od 2026-11-19 | tak | wybory restauracji (spec `2026-11-18-restaurant-picks`, PR1a): zbiór roboczy (jeden wiersz na restauracja + wino, maks. 5) i dziennik zmian; do gości dociera dopiero z publikacją (`snapshot.picks`); serwis, API i ekrany w kolejnych PR |
| ProofLaunchDay (`proof_launch_day`), od 2026-11-22 | tak | dzień uruchomienia raportu wyników (spec `2026-11-18-owner-proof-report`, krok 3): dziennik tylko do dopisywania, najnowszy wiersz to bieżący dzień; serwis, API i ekran w kolejnych krokach |
| GuestInteraction | tak | zapisywana od E02 F1 (spec `2026-10-15-guest-usage-events`) przez `GuestInteractionRepository` (`record`, `listBySession`, `countGuestSessions`, od E04 F1 `usageTotals` — agregaty okna KPI; od E04 F3 `pairingStats` — pokazania i wybory per (danie, wino, źródło z `props.items[].tier`) w oknie, dla A1 i E10 S4; pamięć: do 10 000 zdarzeń). `session_id` = parametr URL `sid` (bez tabeli GuestSession); `source`, `context`, `menuVersion` (= `restaurant.published_at`) w `props`; kolumna `version_id` nie istnieje. Sesja gościa = `session_id` ze zdarzeniem `guest_session_started` |
| ImportJob | tak | wiersze podglądu w kolumnie `rows` (jsonb) zamiast tabeli ImportRow |
| User (`app_user`), Membership, Session | tak | hasło jako skrót scrypt; w `session` tylko SHA-256 tokenu; licznik prób i blokada w `app_user`; `membership.role`: owner, manager, sommelier, waiter. `sommelier_decision.actor_id` wskazuje konto (zwykła kolumna). Od 2026-11-05 (E12 F1): `membership.status` (`active` / `deactivated`), `version`, `deactivated_at`, `deactivated_by`; `AuthRepository.membershipsOf` zwraca tylko aktywne, więc dezaktywowana osoba traci dostęp przy następnym żądaniu |
| AuthEvent (`auth_event`, od 2026-11-05) | tak | dziennik uwierzytelniania (spec `2026-11-04-staff-accounts-and-roles`, E12): `restaurant_id` (FK, może być null), `actor_user_id` i `subject_user_id` (zwykłe kolumny, dziennik przeżywa konto), `type` (CHECK pełnej listy zdarzeń z R11), `meta` (jsonb, tylko klucze `membership_id`, `from`, `to`, `role`, `invitation_id`), `at`; indeks `(restaurant_id, at)`. Od F1 zapisują go zmiany zespołu (rola, dezaktywacja, reaktywacja) **w tej samej transakcji** co zmiana; zaproszenia (F2) piszą `invite_created`, `invite_revoked`, `invite_accepted` w tej samej transakcji (bez adresu e-mail w `meta`); zdarzenia logowania i widok A18 to kolejne fazy |
| AuthToken (`auth_token`, od 2026-11-06) | tak | jednorazowe linki (spec `2026-11-04-staff-accounts-and-roles`, E12 F2): `kind` (`invite`; `reset` w F4), `token_hash` (SHA-256, unikat, 64 znaki; token tylko pokazany raz zapraszającemu, nigdzie zapisany), `restaurant_id` (FK, kaskadowo), `email` (małe litery), `role` (dla zaproszenia: `owner`, `manager` lub `sommelier`, CHECK), `user_id` (null; dla resetu w F4), `platform` (boolean, domyślnie false: ustawia je tylko `inviteOwner`, nigdy nie wywnioskowane z braku członkostwa), `created_by` (zwykła kolumna, jak w dzienniku), `created_at`, `expires_at` (72 h), `used_at`, `revoked_at`. Częściowy indeks unikalny `(restaurant_id, email)` dla nieużytych i niecofniętych zaproszeń: nowe zaproszenie na ten sam adres cofa poprzednie w tej samej transakcji. CHECK: zaproszenie ma lokal i rolę inną niż `waiter`. Porównania adresów w ścieżce zaproszeń robi `lower()` po obu stronach (konto zapisane kiedyś z wielkimi literami jest tą samą osobą; `login` zmniejsza litery, więc takie konto i tak nie zaloguje się, a link mówi „zaloguj się na istniejące konto”) |
| ImportJob | tak | `rows` (jsonb) to sprawdzony podgląd wierszy, `notes` — jak odczytano plik, `result` — wynik zatwierdzenia; **plik nie jest przechowywany** (`storage_key` puste); status `preview_ready` → `confirmed` / `cancelled`; zatwierdzenie atomowe z blokadą wiersza. Rodzaj `sales` od 2026-10-19 (E03 F1): wiersze to pozycje rachunków (tylko kolumny `SALES_FIELDS`), `result.replaced` — zastąpione rachunki |
| SalesRecord (`sales_record`, od 2026-10-19) | tak | pozycje rachunków z POS (spec `2026-10-15-pos-sales-import-attach-rate`, F1): zapis tylko przez zatwierdzony import `sales`, całe rachunki; ponowny import tych samych rachunków (`business_date`, `check_id`) zastępuje je miękko (`replaced_at`); bez nazw pozycji i danych osobowych |
| Tłumaczenia treści (od 2026-10-15) | tak | `dish.translations`, `wine.translations`, `restaurant.translations` (jsonb, domyślnie `'{}'`), `pairing.comment_translations` (jsonb), `restaurant.content_locale` (text, domyślnie `'en'`). Kształt: `{ "pl": { "name": …, "description": … }, "en": { … } }`; pola bazowe zostają w języku `content_locale`. Migawka publikacji niesie tłumaczenia (`snapshot.content`, `snapshot.pairings[].commentTranslations`); starsze migawki bez nich czytane jako `{}`. Spec `2026-10-15-bilingual-content` |
| OpportunityDismissal (`opportunity_dismissal`, od 2026-10-16) | tak | zignorowane okazje sommeliera (spec `2026-10-16-sommelier-opportunities`, F1): jeden wiersz na (`restaurant_id`, `opportunity_key`), aktywny do `expires_at`; `dish_id` / `wine_id` **bez kluczy obcych**; `rule` z `CHECK` na pięć nazw sygnałów. Para z „Dodaj do propozycji” to zwykły wiersz `pairing` (`suggested`, bez wpisu w `sommelier_decision`) |
| RecommendationCode (`recommendation_code`, od 2026-10-18) | tak | kody polecenia (spec `2026-10-16-recommendation-code`, F1): jeden wiersz na wybór wina na G8 (sesja `sid`, wino, porcja, dania, dzień serwisu); kod unikalny w (`restaurant_id`, `service_day`); `dish_ids` jsonb **bez FK**; bez danych osobowych |
| RateLimitBucket (`rate_limit_bucket`, E21 F3) | tak | liczniki limitów żądań (spec `2026-11-04-platform-quality-and-compliance`, R7): PK (`key` varchar(32), `rule` varchar(30), `window_start` timestamptz), `count` int, indeks `window_start`. `key` to skrót HMAC-SHA256 klienta (klucz z `RATE_LIMIT_SECRET` i dnia UTC, 128 bitów), **nigdy adres IP**. Zapis: znany klient okna jednym `update … returning count`, nowy klient przez `insert … on conflict do update … returning count` po zwiększeniu licznika klientów okna (`~clients`); powyżej `RATE_LIMIT_MAX_CLIENTS` do wspólnego wiersza `~overflow` (wspólne dla wszystkich instancji). **Świadomy wyjątek od „każde zapytanie z `restaurant_id`”:** infrastruktura bez danych dzierżawcy, jak health check (`packages/db/AGENTS.md`). Migracja `Migration20261110205126_rate_limit_bucket` addytywna; `down` usuwa tabelę (tylko dev/test) |
| AuditLog (`audit_log`, E14 F1, od 2026-12-19) | tak | dziennik platformy (spec `2026-11-04-platform-admin-and-multi-venue`, R12): `id`, `at`, `actor_user_id` (null dla polecenia operatora), `actor_name`, `action` (CHECK z białą listą `AUDIT_ACTIONS` z `core/ports/platform.ts`), `target_type` (`restaurant`, `organization`, `user`), `target_id`, `restaurant_id`, `organization_id` (zwykłe kolumny bez FK: dziennik przeżywa to, co nazywa), `details` jsonb tylko z kluczy `AUDIT_DETAIL_KEYS` (bez adresów e-mail, haseł, tokenów); indeksy `(at)` i `(restaurant_id, at)`. Dla aplikacji tylko do dopisywania: port `AuditLogRepository` ma wyłącznie `list` (`at desc, id desc`), wpis powstaje w transakcji zmiany (`PlatformWriteRepository`), usuwa wyłącznie operatorska retencja (`PgAuditRetentionRepository`, niezarejestrowana w kontenerze) |
| Recommendation, GuestSession, ImportRow (osobna tabela), EngineVersion, CatalogWine | nie | wejdą razem z funkcjami, które ich potrzebują (osobne specyfikacje) |

## Usuwanie danych: co jest dziś

Opis obecnego zachowania (stan na 2026-11-08), nie decyzja o docelowej polityce. Plan: E13 (ręczne tworzenie i edycja dań i win) i E21 F4 (retencja, eksport, usuwanie danych; spec `2026-11-04-platform-quality-and-compliance`) są zaplanowane i niezaimplementowane.

| Encja | Co jest dziś | Plan |
|---|---|---|
| Danie (`dish`), wino (`wine`) | **Brak tworzenia i usuwania w panelu.** Pozycje powstają tylko z importu (nowe dania to szkice, publikacja je udostępnia gościom), panel zmienia dostępność wina (`active`) i tłumaczenia; status dania (`draft` / `published` / `hidden`) jest wyświetlany. `DELETE /dishes/{id}` i `DELETE /wines/{id}` z `API_SPECIFICATION.md` to kontrakt docelowy, bez trasy w aplikacji | ręczne tworzenie i edycja profili: E13 (edycja), E19 (dostępność win); usuwanie nie jest zdecydowane |
| Pairing | `DELETE /pairings/{id}` usuwa tylko własne pary sommeliera (`source=sommelier`); pary silnika się odrzuca (`rejected`), nie usuwa. Wpis w historii decyzji zostaje | bez zmian |
| Historia decyzji (`sommelier_decision`) | tylko dopisywanie, bez usuwania, bez klucza obcego do pairingu | retencja: E21 F4 |
| Wersja publikacji (`published_version`) | niezmienna, bez usuwania; nowa publikacja dodaje wersję | historia i przywracanie: E13 F3–F4 |
| Import (`import_job`) | **anulowanie** (`DELETE /imports/{id}` ustawia `cancelled`), nie usunięcie wiersza; plik nie jest przechowywany | bez zmian |
| Sprzedaż (`sales_record`) | brak usuwania w aplikacji; ponowny import tych samych rachunków zastępuje je miękko (`replaced_at`); wycofanie jednego importu to ręczne SQL (runbook w sekcji SalesRecord) | retencja: E21 F4 |
| Zdarzenia gości (`guest_interaction`), kody poleceń (`recommendation_code`) | brak usuwania i retencji w MVP | E21 F4 |
| Zignorowana okazja (`opportunity_dismissal`) | „Przywróć” usuwa wiersz; inaczej wygasa z `expires_at` | bez zmian |
| Konto (`app_user`) i członkostwo (`membership`) | **dezaktywacja** członkostwa (`status = deactivated`, osoba i jej ślad zostają), bez usuwania konta; zmiana hasła w panelu jeszcze nie ma | konto i sesje: E12 F3 |
| Zaproszenie (`auth_token`) | **cofnięcie** (`DELETE …/invitations/{id}` ustawia `revoked_at`); zużyte i wygasłe zostają w tabeli | retencja tabel globalnych: E21 F4 |
| Sesja (`session`) | usuwana przy wylogowaniu i po wygaśnięciu; w bazie tylko skrót tokenu | bez zmian |
| Liczniki limitów (`rate_limit_bucket`) | `PgRateLimiter` usuwa wiersze zakończonych okien reguły (najwyżej raz na minutę na proces i regułę, przy kolejnym trafieniu; nieudane usuwanie: ponownie po 10 s); na regułę i okno najwyżej `RATE_LIMIT_MAX_CLIENTS` + 2 wiersze (`~clients` liczy klientów okna, `~overflow` to wspólny licznik trybu awaryjnego) | wpis w rejestrze retencji: E21 F4 |
| Dziennik uwierzytelniania (`auth_event`) | tylko dopisywanie, przeżywa konto | retencja: E21 F4 |
| Restauracja (`restaurant`) | brak polecenia ani ekranu usuwania; pomyłkę przy zakładaniu cofa ręczna transakcja SQL z docs/DEVELOPMENT.md, a użytą restaurację oznacza się `status = 'archived'` w SQL (slug zostaje zajęty) | wstrzymanie i archiwizacja w panelu administratora systemu: E14 F2 |

Poniżej model docelowy.

## Diagram relacji

```mermaid
erDiagram
  Organization ||--o{ Restaurant : owns
  Restaurant ||--o{ Membership : has
  User ||--o{ Membership : has
  Restaurant ||--o{ Dish : serves
  Restaurant ||--o{ Wine : lists
  Dish ||--|| DishProfile : "taste profile"
  Wine ||--|| WineProfile : "wine profile"
  CatalogWine |o--o{ Wine : "same wine (optional)"
  Dish ||--o{ Pairing : ""
  Wine ||--o{ Pairing : ""
  Pairing ||--o{ SommelierDecision : "audit trail"
  User ||--o{ SommelierDecision : makes
  Restaurant ||--o{ PublishedVersion : publishes
  PublishedVersion ||--o{ Recommendation : "precomputed"
  Dish ||--o{ Recommendation : ""
  Wine ||--o{ Recommendation : ""
  Restaurant ||--o{ GuestSession : ""
  GuestSession ||--o{ GuestInteraction : ""
  Restaurant ||--o{ ImportJob : ""
  ImportJob ||--o{ ImportRow : ""
  Restaurant ||--o{ SalesRecord : "optional CSV"
  Restaurant ||--o{ RestaurantPick : "restaurant picks"
  Wine ||--o{ RestaurantPick : "marked wine"
  Restaurant ||--o{ PickEdit : "picks history"
  Restaurant ||--o{ ProofLaunchDay : "results report launch day"
  Restaurant ||--o{ OpportunityDismissal : "ignored opportunities"
  Restaurant ||--o{ RecommendationCode : "recommendation codes"
  Wine ||--o{ RecommendationCode : "chosen wine"
  EngineVersion ||--o{ Pairing : "scored by"
  EngineVersion ||--o{ Recommendation : "scored by"
```

## Encje

### Restaurant

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| organization_id | uuid FK | grupa restauracyjna (plan Group) |
| slug | text unique | `^[a-z0-9-]{2,40}$`, publiczny link i QR |
| name, tagline | text | |
| content_locale | text | `pl` / `en` (domyślnie `en`): język pól bazowych (tagline, city, nazwy i opisy dań, notatki o winach i notatki sommeliera) |
| translations | jsonb | `{pl?: {tagline, city}, en?: {…}}`; brak tłumaczenia → pole bazowe |
| address, city, country | text | |
| currency | char(3) | `PLN` |
| timezone | text | `Europe/Warsaw` |
| wine_director_user_id | uuid FK → User | nazwisko pokazywane gościom |
| settings | jsonb | `{showUnreviewed: bool, showScores: bool, glassPourMl: 150, locale: "en", theme?: {accent, header, headingFont, demoSince?}}`; `theme` to motyw strony gościa i tryb demo (spec `2026-12-04-il-padrino-tenant`), wartości z list w `core`, ustawia `restaurant:theme` |
| status | enum | `onboarding`, `active`, `paused`, `archived`; od E14 F1 egzekwowany: `paused` i `archived` pokazują gościom wyłącznie G15 (API publiczne 403 `restaurant_unavailable`), a personelowi 403 `restaurant_suspended` w całym panelu (`restaurantAvailability`, `authorize`) |
| status_version | int | domyślnie 1 (E14 F1); rośnie wyłącznie przy zmianie `status` przez `PlatformWriteRepository` (`expectedVersion` poleceń cyklu życia), nie przy edycji danych lokalu |
| current_version_id | uuid FK → PublishedVersion | co widzą goście |
| published_at | timestamptz | |
| external_refs | jsonb | identyfikatory w POS / e-menu (przyszłe integracje) |
| created_at, updated_at | timestamptz | |

### User, Membership

| User | | Membership | |
|---|---|---|---|
| id | uuid PK | id | uuid PK |
| email | citext unique | user_id | uuid FK |
| name | text | restaurant_id | uuid FK |
| password_hash | text | role | enum `owner`, `manager`, `sommelier`, `waiter` |
| last_login_at | timestamptz | status | enum `active` (domyślnie), `deactivated` |
| is_staff | boolean, domyślnie false (E14 F1): administrator platformy; ustawia i zdejmuje wyłącznie `platform:grant-staff` / `platform:revoke-staff` z wpisem `audit_log`; nie daje dostępu do panelu lokalu | | |
| | | version | int, domyślnie 1; rośnie przy każdej zmianie roli lub statusu (`expectedVersion`) |
| | | deactivated_at, deactivated_by | timestamptz, uuid (konto, które odebrało dostęp; bez FK) |
| | | created_at | timestamptz |

Unikat `(user_id, restaurant_id)`: jedna rola osoby w lokalu. **Zaproszenia (E12 F2, migracja `Migration20261106114659_auth_token`):** `PgInvitationRepository` (`src/repositories/invitations.ts`). Zużycie linku to jeden `update auth_token set used_at … where token_hash = ? and used_at is null and revoked_at is null and expires_at > ? returning`: dwa równoległe przyjęcia dają jedno konto i jedno członkostwo (drugie czeka na blokadę wiersza i dostaje „link nieważny”). Zapraszający musi w chwili przyjęcia nadal być aktywny z `team.manage` i uprawniony do tej roli (wiersz członkostwa czytany `for share`, więc równoległa dezaktywacja, która bierze go `for update`, jest widoczna albo czeka); zaproszenie platformy (`platform = true`, `inviteOwner`, E14) jest przy przyjęciu oceniane regułą platformy: rola `owner`, lokal bez aktywnego właściciela (wiersz lokalu blokowany `for update`, więc dwa linki platformy nie zrobią dwóch „pierwszych” właścicieli) i konto platformy nie jest aktywnym `team.manage` w tym lokalu; ta sama reguła obowiązuje przy tworzeniu. Brak członkostwa zapraszającego unieważnia zaproszenie zwykłe. Migracja **przerywa się**, zanim cokolwiek zmieni, gdy istnieje lokal ze slugiem `accept`, `reset` albo `account` (te adresy to teraz trasy obok `[slug]`); trzeba go wcześniej przemianować (slug jest na wydrukowanych kodach QR). `down` usuwa tabelę. Zmiany roli i statusu przechodzą przez `PgTeamRepository.applyChange` (jedna transakcja: blokada wierszy właścicieli lokalu i celu `select … for update` w kolejności `id`, kontrola wersji, reguła „lokal ma co najmniej jednego aktywnego właściciela”, zdarzenie `auth_event`, `update`). Migracja `Migration20261105160730_team_status_and_auth_event` jest addytywna (stare wiersze: `active`, wersja 1); jej `down` usuwa kolumny i tabelę, więc zdezaktywowani odzyskują dostęp. **Wycofanie obrazu aplikacji po tej migracji jest niebezpieczne:** kod sprzed F1 ignoruje `membership.status`, więc po cofnięciu aplikacji do tego kodu przy zastosowanej migracji zdezaktywowane osoby odzyskują dostęp. Przed takim wycofaniem przywróć stan dostępu (usuń membership zdezaktywowanych skryptem operatora) albo unieważnij sesje (`delete from session`), a po wycofaniu zdezaktywuj ich ręcznie. Dezaktywacja działa w czasie żądania (`membershipsOf` filtruje `status = 'active'`, sesja zostaje w bazie), więc reaktywacja z założenia ożywia dotychczasowe sesje osoby (do ich wygaśnięcia po 12 h); jeśli ma wymagać nowego logowania, trzeba usunąć jej sesje. Plan `2026-11-04-product-completion-plan` Q19; ta sama adnotacja jest w specyfikacji E11 (sekcja „Adnotacje do runbooku”) i wejdzie do `docs/DEPLOYMENT.md`, którego jeszcze nie ma.

System Administrator to flaga `is_staff` na User (poza Membership), od E14 F1 w bazie (`Migration20261205110001_platform_staff_and_audit_log`: `app_user.is_staff`, `restaurant.status_version`, `audit_log`; tylko addytywna). Migracja **przerywa się**, zanim cokolwiek zmieni, gdy istnieje lokal ze slugiem `platform` albo `org` (trasy `/admin/platform`, `/admin/org/…`); przed wydaniem uruchom `npm run restaurants:check-reserved`. Zmiana statusu lokalu i flagi staffu powstaje w jednej transakcji z wpisem `audit_log` (`PgPlatformWriteRepository`: blokada wiersza lokalu i kontrola `status_version`; przy staffie blokada wszystkich kont staff w kolejności `id`, ostatniego staffu nie da się cofnąć). **Wycofanie obrazu aplikacji po tej migracji jest niebezpieczne:** kod sprzed E14 F1 ignoruje `restaurant.status`, więc wstrzymany lokal znów byłby publiczny; przed wycofaniem ustaw takim lokalom `active` albo pogódź się z ich widocznością (`docs/DEPLOYMENT.md`).

### Dish

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| restaurant_id | uuid FK | |
| name | text | |
| description | text | |
| translations | jsonb | `{pl?: {name, description}, en?: {…}}` (limity jak pól bazowych: nazwa 120, opis 1000 znaków) |
| category | text | `Starters`, `Mains`, `Desserts` (słownik per restauracja) |
| price | numeric | |
| status | enum | `draft`, `published`, `hidden` |
| sort_order | int | |
| external_ref | text | ID w POS / e-menu |
| import_job_id | uuid FK null | pochodzenie |
| deleted_at | timestamptz null | soft delete (historia analityki) |

### DishProfile (1:1 z Dish; w implementacji embeddable, kolumny `profile_*`)

| Pole | Typ | Zakres |
|---|---|---|
| dish_id | uuid PK FK | |
| intensity, fat, salt, sweetness, acidity, spice, umami, smoke, creaminess | smallint | 0–5 |
| protein | enum | `beef`, `game`, `poultry`, `pork`, `fish`, `shellfish`, `vegetable`, `mushroom`, `dairy`, `dessert` |
| cooking | enum | `raw`, `cured`, `poached`, `seared`, `roasted`, `grilled`, `braised`, `fried`, `baked`, `none` |
| source | enum | `draft` (import, reguły lub lokalny LLM), `confirmed` (personel) |
| drafted_by | text | `rules-1.0`, `local-llm:qwen2.5-7b`, … |
| confirmed_by, confirmed_at | text, timestamptz | kto i kiedy potwierdził (E13 F2: `profile_confirmed_by` w tabeli `dish`; nazwa wyświetlana, nie klucz obcy); `confirmed_at` ustawia „Zapisz i potwierdź”, „Zapisz jako szkic” zeruje oba |
| embedding | vector(384) null | opcjonalnie, pgvector; podobieństwo dań |

### ProfileEdit (E13 F2, tabela `profile_edit`)

Dziennik zmian profili smaku, tylko do dopisywania (jak `sommelier_decision`). Wiersz powstaje w tej samej transakcji co zapis profilu i tylko przy faktycznej zmianie (skale lub stan szkic/potwierdzony).

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| restaurant_id | uuid FK | każde zapytanie z `restaurantId` |
| kind | enum | `dish`, `wine` |
| subject_id | uuid | **bez klucza obcego**: historia przeżywa usunięcie dania lub wina |
| actor, actor_id | text, uuid null | wyświetlana nazwa i konto (zwykłe kolumny, historia przeżywa konta) |
| before, after | jsonb | skale i stan (`source`, `confirmedAt`, `confirmedBy`) przed i po |
| created_at | timestamptz | czas z `Clock` aplikacji; indeks `(restaurant_id, created_at)` |

Odcisk profilu (`profileVersion`, `core/src/services/catalog/profile-rules.ts`) to `expectedVersion` formularzy i `If-Match` API: dania i wina nie mają kolumny wersji, więc odcisk obejmuje skale i stan.

### CatalogEdit (E13 C1, tabela `catalog_edit`)

Dziennik zmian pól dania i wina (nazwa, opis, kategoria, cena; producent, nazwa, rocznik, region, kraj, nota, numer na karcie, ceny), tylko do dopisywania. Wiersz powstaje w tej samej transakcji co zapis i tylko przy faktycznej zmianie po normalizacji.

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| restaurant_id | uuid FK | każde zapytanie z `restaurantId` |
| kind | enum | `dish`, `wine` |
| subject_id | uuid | **bez klucza obcego**: historia przeżywa usunięcie dania lub wina |
| action | enum | `create`, `update`, `hidden`, `shown` (C1 zapisuje `update`, C2 `hidden` i `shown` z `before` / `after` `{status}`; C3 `create` z `before` `null` i `after` z wszystkimi polami nowej pozycji; dla wina także `style` i `grape`, a przy numerze „następny wolny” faktycznie nadany `listNumber`) |
| actor, actor_id | text, uuid null | wyświetlana nazwa i konto (zwykłe kolumny) |
| before, after | jsonb | **tylko zmienione pola** (`null` w `before` przy `create`) |
| identity | boolean | zmiana nazwy dania albo producenta, nazwy lub rocznika wina: pary sommeliera wymagają drugiego spojrzenia („Check after rename”, wiersz w „Do przeglądu”) |
| created_at | timestamptz | czas z `Clock` aplikacji; indeks `(restaurant_id, kind, subject_id, created_at)` |

Odcisk pól (`dishFieldsVersion`, `wineFieldsVersion`, `core/src/services/catalog/catalog-edit-rules.ts`) to `expectedVersion` formularzy i `If-Match` API; obejmuje tylko edytowalne pola, więc zmiana profilu, tłumaczeń albo dostępności nie daje konfliktu. Unikalność: nazwa dania po `normKey` (także szkice i ukryte), klucz `producent|nazwa|rocznik` wina i numer na karcie (tylko gdy się zmienia), sprawdzane w transakcji pod blokadą doradczą `hashtext('catalog:' || restaurant_id)`, którą bierze też zatwierdzenie importu katalogu.

### ProofLaunchDay (`proof_launch_day`), od 2026-11-22

Dzień uruchomienia raportu wyników (spec `2026-11-18-owner-proof-report`, R5): pierwszy dzień biznesowy, w którym goście mogli korzystać z Wine Match; wyznacza stałe okno bazowe (28 dni przed). Dziennik tylko do dopisywania: zmiana dnia to nowy wiersz z powodem, nigdy edycja ani usunięcie (port `ProofLaunchRepository` ma tylko `current`, `history`, `append`). Kolumny: `id` uuid PK, `restaurant_id` FK, `seq` int (1, 2, … na restaurację), `launch_day` date, `reason` varchar(200) null, `set_by_role` (rola, nie dane osobowe; `text` z `CHECK` na te same cztery role co `membership.role`), `set_by_membership_id` uuid null (zwykła kolumna, do audytu), `set_at` (czas z zegara aplikacji); unikat `(restaurant_id, seq)`, indeks `(restaurant_id, set_at)`, `CHECK (seq >= 1)` i `CHECK (seq = 1 OR (reason IS NOT NULL AND char_length(btrim(reason)) > 0))`, więc baza sama odmawia drugiego wpisu bez powodu, także złożonego z samych spacji (`btrim` obcina spacje; serwis przycina też tabulatory i nowe linie, `normalizeReason`), i `CHECK` na rolę. Zapis bierze `pg_advisory_xact_lock(hashtext('proof_launch:' || restaurant_id))`, czyta najnowszy wiersz, sprawdza `expectedCurrent` (id wiersza, który zapisujący widział; inaczej `VersionConflictError`) i powód (`reason_required`, `reason_too_long`), po czym wstawia `seq + 1`. Obowiązuje najnowszy wiersz. Reguły: `core/src/services/proof/launch-rules.ts`.

### RestaurantPick (`restaurant_pick`) i PickEdit (`pick_edit`), od 2026-11-19

Wybory restauracji (spec `2026-11-18-restaurant-picks`, R1, R3). Do 5 win restauracji, które ma oznaczone jako „Wybór restauracji”. Zbiór roboczy zmienia się od razu, a goście widzą go dopiero z publikacją (migawka, `snapshot.picks`). Warstwa kolejności, serwis i trasy powstają w kolejnych PR; sam wpis do migawki i tabele są już w modelu.

`restaurant_pick`: `id` uuid PK, `restaurant_id` FK, `wine_id` FK (`on delete cascade`, w praktyce nieużywane: wina usuwa się miękko), `set_at`, `set_by`, `set_by_id` (konto, zwykła kolumna), unikat `(restaurant_id, wine_id)`, indeks `wine_id`. Zapytania łączą wino i pomijają wina z `deleted_at`. Limit 5 liczy także wybory win nieaktywnych (reaktywacja wina nie może dać więcej niż 5 aktywnych) i jest sprawdzany pod blokadą wiersza restauracji (`for update`, ta sama, którą bierze publikacja), więc równoległe zapisy nie przekroczą limitu, a publikacja widzi zbiór w całości sprzed albo po zmianie. Do migawki trafiają tylko wybory win aktywnych w chwili publikacji.

`pick_edit`: dziennik tylko do dopisywania (jak `profile_edit`): `id`, `restaurant_id` FK, `wine_id` (**bez klucza obcego**), `enabled` (true = oznaczone; nie `on`, to słowo zastrzeżone SQL), `actor`, `actor_id`, `before` i `after` (jsonb, posortowane id win zbioru przed i po), `at` (czas z `Clock`), indeks `(restaurant_id, at)`. Wiersz powstaje w tej samej transakcji co zmiana i tylko przy faktycznej zmianie.

Odcisk zbioru (`picksVersion`, `core/src/services/picks/picks-rules.ts`) to przyszłe `expectedVersion` formularzy: posortowana lista id, bez `node:crypto`.

### Wine

Pozycja na karcie konkretnej restauracji (cena i dostępność są lokalne).

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| restaurant_id | uuid FK | |
| catalog_wine_id | uuid FK null | powiązanie z globalnym katalogiem (ten sam rocznik w wielu lokalach; przyszłe rekomendacje między restauracjami) |
| producer, name | text | |
| vintage | smallint null | null = NV |
| region, country | text | |
| grapes | text[] | pierwszy szczep = dominujący |
| list_number | int | numer na karcie („List no.”) |
| glass_price | numeric null | null = tylko butelka |
| glass_pour_ml | smallint | 150; 75 dla win słodkich |
| bottle_price | numeric | |
| bottle_size_ml | smallint | 750, 500, 1500 |
| active | bool | dostępne dziś (natychmiastowe, bez publikacji) |
| colour_hex | char(7) | kolor do „Match glass” |
| tasting_note | text | |
| translations | jsonb | `{pl?: {tastingNote, region, country}, en?: {…}}`; nazwy win i producentów nie są tłumaczone |
| stock_qty | int null | przyszłe: inventory |
| external_ref | text | ID w POS |

### WineProfile (1:1 z Wine; w implementacji embeddable, kolumny `profile_*`)

| Pole | Typ | Zakres |
|---|---|---|
| wine_id | uuid PK FK | |
| sweetness, acidity, tannin, body, fruitiness, oak, aromatic, freshness | smallint | 0–5 |
| alcohol | numeric(3,1) | % |
| style | enum | `sparkling`, `white`, `rose`, `orange`, `red`, `sweet` |
| adventurous | bool | poza klasycznymi oczekiwaniami (orange, PIWI, mniej znane regiony) |
| source | enum | `grape_defaults`, `catalog`, `confirmed`; w UI wszystko poza `confirmed` to „szkic”. Zapis „jako szkic” daje `grape_defaults` (istniejące `catalog` zostaje); w domenie brak `source` = `confirmed` |
| confirmed_by, confirmed_at | text, timestamptz | jak w DishProfile (E13 F2: kolumny `profile_confirmed_by`, `profile_confirmed_at` w tabeli `wine`) |
| embedding | vector(384) null | opcjonalnie |

### Pairing

Relacja Dish ↔ Wine z decyzją sommeliera. Unikalność `(dish_id, wine_id)`.

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| restaurant_id | uuid FK | |
| dish_id, wine_id | uuid FK | |
| status | enum | `suggested`, `approved`, `modified`, `rejected` |
| role | enum null | `primary`, `alternative`, `best_value`; max 1 `primary` na danie (indeks częściowy) |
| rank | smallint null | kolejność ustalona przez sommeliera |
| comment | varchar(140) null | „Why it works” w słowach sommeliera |
| comment_translations | jsonb | `{pl?: string, en?: string}`, każde do 140 znaków; gość widzi notatkę w swoim języku, inaczej `comment` |
| model_score | smallint | 0–99, wynik silnika przy ostatnim przeliczeniu |
| factors | jsonb | czynniki reguł `[{rule, delta}]` (wyjaśnialność) |
| engine_version | text FK | |
| source | enum | `engine`, `sommelier` |
| version | int | optymistyczna blokada (`If-Match`) |
| dirty | bool | zmiana od ostatniej publikacji |
| updated_by, updated_at | | |

```sql
create unique index pairing_one_primary on pairing (dish_id)
  where role = 'primary' and status in ('approved', 'modified');
```

### SommelierDecision (audit trail, append-only)

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| pairing_id | uuid FK | |
| user_id | uuid FK | |
| action | enum | `approve`, `modify`, `reject`, `restore`, `set_role`, `reorder`, `comment`, `create`, `delete` |
| before, after | jsonb | stan pary przed / po |
| created_at | timestamptz | |

Status pary jest pochodną ostatnich decyzji; tabela umożliwia raport „co zmieniono przed weekendem” i uczenie modelu na decyzjach sommelierów.

### PublishedVersion

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| restaurant_id | uuid FK | |
| number | int | kolejny numer |
| snapshot | jsonb | menu, wina, pary, ustawienia (to, co serwuje publiczne API). W implementacji: `pairings` (z `commentTranslations`) i `content` — tłumaczenia restauracji, dań i win, które widzą goście (zmiana tłumaczenia to zmiana do publikacji). **Od 2026-11-16 (E13 F1, `schema: 2`)** także `profiles.dishes[]` / `profiles.wines[]` (`{id, profile}`: same skale silnika każdego nieusuniętego dania i wina, także ukrytych i nieaktywnych; bez `source` i danych o potwierdzeniu) oraz `menu.dishIds` (dania, które wersja zna: opublikowane, ukryte i zwolnione ze szkicu tą publikacją). **Od 2026-11-19 (wybory restauracji, `schema: 3`)** także `picks: { wineIds, rankingVersion }`: posortowane id aktywnych win z zestawu w chwili publikacji i `RANKING_LAYER_VERSION` kodu, który publikował (obok wersji silnika, żeby dało się odtworzyć, co gość widział); wersja `schema: 2` nie ma `picks` i jest czytana z pustym zbiorem (`readSnapshot` akceptuje `schema >= 2`), a nowszy odczyt starej wersji nic w niej nie zmienia. Typ `PublishedSnapshot` i `buildSnapshot` / `readSnapshot` są w `core/src/services/publishing/snapshot.ts`. Wersja bez `schema` jest czytana jak dawniej (profile i widoczność z danych bieżących); migracja `Migration20261116160715_published_snapshot_v2` dopisała te pola tylko do najnowszej wersji każdej restauracji |
| changes_count | int | |
| published_by, published_at | | |

**Co widzi gość (`PublishedView`, `core/src/services/publishing/published-view.ts`, E13 F1).** Jedna funkcja (`resolveView` / `loadPublishedView`) dla wszystkich ścieżek gościa, publicznego API, kodu polecenia i „Skuteczności par”:

| Dane | Źródło |
|---|---|
| pary, tłumaczenia, profile smaku, skład karty | migawka obowiązującej wersji |
| nazwa, opis bazowy, cena dania; ceny wina, `wine.active`; `dish.status = hidden`; ustawienia gościa | dane bieżące (działają natychmiast) |

Danie jest widoczne, gdy jest w `menu.dishIds`, istnieje i ma bieżący status `published` (ukrycie i odkrycie działa od razu, w obie strony). Wino jest widoczne, gdy istnieje i ma profil w migawce; danie lub wino dodane po ostatniej publikacji czeka na następną. Restauracja nigdy nieopublikowana pokazuje stan bieżący. Licznik „niepublikowane zmiany” obejmuje też dania i wina, których profil różni się od migawki albo których migawka nie zna (`countProfileChanges`).

Niezmienna; rollback = ustawienie `restaurant.current_version_id` na wcześniejszą wersję.

### OpportunityDismissal (`opportunity_dismissal`)

Zignorowane okazje w panelu sommeliera (spec `2026-10-16-sommelier-opportunities`, R6). Okazje liczymy przy odczycie (bez tabeli wyników); ta tabela trzyma tylko „Ignoruj”.

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | z `IdGenerator`; ponowne „Ignoruj” zachowuje id |
| restaurant_id | uuid FK → `restaurant`, not null | zakres tenanta |
| opportunity_key | text not null | przedmiot okazji, np. `glass_match_unpaired:{dishId}`, `wine_unpaired:{wineId}`, `dish_no_primary:{dishId}:{none\|no_primary\|primary_hidden}`; **unique (`restaurant_id`, `opportunity_key`)** |
| rule | text not null | `CHECK` na `dish_no_primary`, `ordered_not_reviewed`, `glass_match_unpaired`, `wine_unpaired`, `shown_rarely_chosen` (wszystkie pięć od F1) |
| dish_id, wine_id | uuid null, **bez FK** | danie i wino z chwili zignorowania (lista „Zignorowane”); wiersz przeżywa usunięcie dania lub wina |
| dismissed_by | text not null | nazwa autora (`actor.name`) |
| dismissed_by_id | uuid null | konto autora (zwykła kolumna, jak `sommelier_decision.actor_id`) |
| dismissed_at, expires_at | timestamptz not null | `expires_at = dismissed_at + 30 dni` (`DISMISS_DAYS`); aktywna, gdy `expires_at > now` |

Zapis: `insert … on conflict (restaurant_id, opportunity_key) do update` (przedłuża termin, zmienia autora). „Przywróć” usuwa wiersz. Migracja `Migration20261016152214_opportunity_dismissal` jest addytywna; `down` usuwa tabelę bez strat dla biznesu (okazje po prostu wrócą).

### RecommendationCode (`recommendation_code`)

Kod polecenia wydany na G8 (spec `2026-10-16-recommendation-code`, F1; R1–R5, R11, R13). Jeden wiersz = jeden wybór (Q5, Q19), nie odsłona. Wydanie jest jak telemetria (AGENTS §1.3, wyjątek Q7); potwierdzenie przez kelnera (F2) i dopasowanie w POS (F3) dojdą w kolejnych fazach.

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | z `IdGenerator`; kandydat kodu jest czytany z tego samego UUID |
| restaurant_id | uuid FK → `restaurant`, not null | zakres tenanta |
| service_day | date not null | dzień serwisu `Europe/Warsaw`, kończy się o 04:00 czasu lokalnego (`serviceDay`, liczone na lokalnych składnikach, R2) |
| code | varchar(4) not null | `L D L` z alfabetu `ACDEFGHJKLMNPRTUVWXY` i cyfr `2–9`, awaryjnie `L D L D`; **unique (`restaurant_id`, `service_day`, `code`)** |
| session_id | uuid not null | anonimowy `sid` (E02) |
| source | text not null | `CHECK`: `guest` (G8) \| `staff` (ścieżka kelnera E08) |
| context | text not null | `CHECK`: `dish` (1 danie) \| `table` (2–12 dań) \| `direct` (bez dania) |
| wine_id | uuid FK → `wine`, not null | wino aktywne w chwili wydania |
| dish_ids | jsonb not null | posortowane, bez duplikatów, tylko opublikowane dania restauracji; `[]` dla `direct`; **bez FK** |
| serving | text not null | `CHECK`: `glass` \| `bottle` (kieliszek tylko dla wina z ceną kieliszka) |
| menu_version | timestamptz null | `restaurant.published_at` w chwili wydania |
| tier | text null | `CHECK`: `sommelier_primary` \| `sommelier` \| `engine`; tylko wybór gościa do jednego dania (Q18), inaczej null |
| engine_version | varchar(40) not null | `ENGINE_VERSION` |
| issued_at | timestamptz not null | `clock.now()` |
| confirmed_at | timestamptz null | „Zamówione” w G9 (F2); `coalesce` — drugie potwierdzenie nie zmienia czasu |
| confirmed_by | varchar(20) null | `actor` potwierdzenia (`staff_view`) |

Indeksy: unikalny `recommendation_code_choice_unique` (`restaurant_id`, `service_day`, `session_id`, `wine_id`, `serving`, `dish_ids`) — ten sam wybór w tym samym dniu ma jeden kod (R3), a prefiks indeksu liczy polecenia sesji (limit 30 gość / 300 kelner, R13); (`restaurant_id`, `issued_at`). Zapis: `insert … on conflict do nothing returning`, po konflikcie odczyt po kluczu wyboru (`existing`) albo `code_taken` (do 6 prób 3-znakowych i 6 prób 4-znakowych, Q4). Pamięć (`DATA_SOURCE=memory`) trzyma najwyżej 10 000 poleceń. Migracja `Migration20261018125821_recommendation_code` jest addytywna; `down` usuwa tabelę (tylko dev/test — w produkcji wycofanie to poprzedni obraz aplikacji, schemat zostaje). Retencja: brak w MVP (Q14). Kolumna `sales_record.recommendation_code` dodana w F3 (migracja `Migration20261021190119_sales_record_recommendation_code`, sekcja SalesRecord).

### Recommendation (precomputed cache)

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | |
| version_id | uuid FK → PublishedVersion | |
| dish_id | uuid FK | |
| context_key | text | znormalizowane preferencje, np. `serving=glass;styles=red;max=60` lub `default` |
| items | jsonb | `[{wineId, matchScore, rankScore, tier, role, bestValue, why}]` |
| engine_version | text | |
| created_at | timestamptz | |

Wariant `default` dla każdego dania liczony przy publikacji; pozostałe na żądanie i zapisywane (LRU / TTL do następnej publikacji). Zapytania o stolik cache’owane po posortowanej liście `dish_id` + `context_key`.

### GuestSession, GuestInteraction

| GuestSession | | GuestInteraction | |
|---|---|---|---|
| id | uuid PK (losowy UUID v4 w parametrze URL `sid`, bez ciasteczek i pamięci przeglądarki, bez danych osobowych) | id | bigint PK |
| restaurant_id | uuid FK | session_id | uuid FK |
| started_at | timestamptz | restaurant_id | uuid FK |
| source | enum `qr`, `link`, `staff` | name | text — nazwa eventu (lista w SCREEN_SPECIFICATION) |
| user_agent_class | text (`ios`, `android`, `desktop`) | dish_id, wine_id | uuid null |
| table_label | text null (opcjonalnie w QR: `?t=12`) | props | jsonb (`prefs`, `wineIds`, `serving`, `context`) |
| | | version_id, engine_version | |
| | | created_at | timestamptz |

Partycjonowanie miesięczne. Brak cookies śledzących i danych osobowych gościa. **Stan (E02 F1):** tabeli GuestSession nie ma — sesja to `sid` z URL, a jej źródło (`qr` / `link`) jest w `props.source` zdarzenia `guest_session_started`; kelner (`staff`) nie ma sesji gościa. Bez IP, UA, numeru stolika i tekstu od gościa.

### ImportJob, ImportRow

| ImportJob | | ImportRow | |
|---|---|---|---|
| id | uuid PK | id | uuid PK |
| restaurant_id | uuid FK | import_job_id | uuid FK |
| kind | enum `menu`, `wines`, `sales` | row_number | int |
| file_name, file_type, file_size | | raw | jsonb (oryginalne komórki) |
| storage_key | text (obiekt w S3) | parsed | jsonb (pola po mapowaniu i poprawkach) |
| status | enum `uploaded`, `parsing`, `preview_ready`, `confirmed`, `failed`, `cancelled` | issues | text[] |
| column_mapping | jsonb | include | bool |
| parser | text (`csv`, `xlsx`, `pdf-text`, `pdf-ocr`, `local-llm`) | result_entity_id | uuid null |
| error | text null | | |
| created_by, created_at, confirmed_at | | | |

### SalesRecord (`sales_record`, import CSV / XLSX z POS, później API POS)

Spec `2026-10-15-pos-sales-import-attach-rate` (E03), faza 1, migracja `Migration20261019064652_sales_record`. Jedna linia = jedna pozycja rachunku z eksportu POS.

**Kod polecenia (E09 F3, spec `2026-10-16-recommendation-code`, migracja `Migration20261021190119_sales_record_recommendation_code`):** kolumna `recommendation_code varchar(4) null` (znormalizowany kod albo null; komentarz z POS nigdy nie trafia do bazy, R8) i częściowy indeks `sales_record_recommendation_code_idx` (`restaurant_id`, `business_date`, `recommendation_code`) `where recommendation_code is not null`. Dopasowanie w POS (R9) nie jest zapisywane: liczy się przy odczycie — kod polecenia dnia (`business_date` = `service_day`) na dowolnej linii aktywnego rachunku, którego suma ilości `wine_glass` + `wine_bottle` > 0. `down` tej migracji usuwa kolumnę razem z kodami z importów: tylko dev/test; w produkcji wycofanie = poprzedni obraz aplikacji.

| Pole | Typ | Uwagi |
|---|---|---|
| id | uuid PK | `IdGenerator` |
| restaurant_id | uuid FK → `restaurant`, not null | zakres tenanta w każdym zapytaniu |
| import_job_id | uuid FK → `import_job`, not null | z którego importu pochodzi linia (audyt, wycofanie) |
| business_date | date, not null | dzień biznesowy z POS, bez konwersji stref (Q17) |
| check_id | varchar(64), not null | numer rachunku/paragonu unikalny w dniu biznesowym — **nie** numer stolika (Q17) |
| covers | smallint null, `CHECK (covers BETWEEN 0 AND 999)` | goście rachunku, powtarzani w liniach; liczy się `max` |
| item_type | text, `CHECK` `food`, `wine_glass`, `wine_bottle`, `other` | |
| quantity | numeric(10,3) → `number`, not null, `CHECK (quantity <> 0)` | ujemna = zwrot / storno |
| net_amount | numeric(12,2) → `number`, not null | netto linii, PLN (Q9) |
| replaced_at | timestamptz null | ustawione, gdy nowszy import zastąpił rachunek; odczyty biorą tylko `replaced_at IS NULL` |
| replaced_by_job_id | uuid FK → `import_job` null | który import zastąpił |
| created_at | timestamptz | |

Indeks `(restaurant_id, business_date, check_id)`. **Nie ma** `item_name`, `dish_id`, `wine_id` (Q10, Q18): nazwa pozycji nie jest zapisywana nigdzie, ani w `import_job.rows`, ani w podglądzie (issue #90): kolumna nazwy tylko wskazuje nagłówek i kod polecenia, kolumny spoza listy pól importu (gość, kelner, płatność, komentarz) nie trafiają nigdzie. Kolumna `recommendation_code` dojdzie addytywnie w E09 F3.

**Zapis** (`PgImportRepository.confirm`, jedna transakcja): blokada wiersza zadania (`FOR UPDATE`; podwójne kliknięcie → `job_closed`), `pg_advisory_xact_lock(hashtext('sales_record:' || restaurant_id))` (dwa importy tych samych rachunków po kolei), `UPDATE … SET replaced_at, replaced_by_job_id` dla aktywnych linii tych samych (`business_date`, `check_id`), wstawienie nowych linii, zamknięcie zadania. Zapisywane są tylko pełne rachunki: rachunek z linią odznaczoną albo z błędem nie jest zapisany i niczego nie zastępuje.

**Odczyt** (`SalesRepository`): `checkTotals` sumuje aktywne linie per rachunek (`GROUP BY business_date, check_id`, `SUM … FILTER`), `dataRange`, `countChecks`; reguły wskaźnika w `core` (`computeSalesKpis`). Wine Attach Rate = rachunki z jedzeniem i winem / rachunki z jedzeniem (Q7, per rachunek; rachunek „ma” typ, gdy suma ilości tego typu > 0).

**Wycofanie (runbook, Q19).** Migracji `sales_record` **nie cofamy (`migration:down`) w produkcji, gdy tabela ma dane** — `down` usuwa linie, których restauracja może już nie mieć w plikach. Wycofanie wdrożenia = poprzedni obraz aplikacji; schemat zostaje (tabela addytywna, poprzedni kod jej nie dotyka). Przed migracją `pg_dump`. Wycofanie **jednego importu** (bez UI, ręcznie, po sprawdzeniu `import_job.id` i restauracji):

```sql
begin;
-- 1. usuń linie wycofywanego importu
delete from sales_record where restaurant_id = :restaurant and import_job_id = :job;
-- 2. przywróć linie, które ten import zastąpił
update sales_record set replaced_at = null, replaced_by_job_id = null
 where restaurant_id = :restaurant and replaced_by_job_id = :job;
commit;
```

Wycofuj od najnowszego importu danej restauracji (jeśli późniejszy import zastąpił linie tego importu, najpierw wycofaj tamten).

### EngineVersion

| Pole | Typ |
|---|---|
| id | text PK (np. `wm-rules-1.0.0`) |
| kind | enum `rules`, `learned` |
| config | jsonb (wagi, progi) |
| released_at | timestamptz |

## Przyszłość bez przebudowy

| Funkcja | Jak model to umożliwia |
|---|---|
| Integracja POS / e-menu | `external_ref` na Restaurant, Dish, Wine; SalesRecord z `check_id` |
| Inventory, dostępność w czasie rzeczywistym | `Wine.stock_qty`, `active`; webhook POS aktualizuje bez publikacji |
| Forecasting, pricing intelligence | SalesRecord + GuestInteraction (popyt pokazany vs. zrealizowany) |
| Optymalizacja portfela | CatalogWine + skuteczność par w wielu lokalach |
| Marketplace importerów | CatalogWine z dostawcą; osobna tabela ofert, nigdy w Pairing ani Recommendation |
| Profile smaku gości, rekomendacje między restauracjami | GuestSession → opcjonalne konto gościa; CatalogWine łączy te same wina w różnych lokalach |
| Model uczony (LightGBM) | SommelierDecision (etykiety) + GuestInteraction (konwersje) + `factors` jako cechy |
