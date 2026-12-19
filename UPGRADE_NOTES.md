# Upgrade notes

Co musi zrobić operator instalacji (albo restauracja, albo integrator API), żeby przejść na nowe wydanie, gdy zmiana **nie jest wstecznie zgodna**. Zmiany zgodne idą tylko do [CHANGELOG.md](CHANGELOG.md). Co jest kontraktem i co jest zmianą łamiącą: [BACKWARD_COMPATIBILITY.md](BACKWARD_COMPATIBILITY.md). Proces wydania: [docs/RELEASING.md](docs/RELEASING.md).

Zasady:

- PR ze zmianą łamiącą dopisuje wpis w `## [Unreleased]` **w tym samym PR-ze** (i oznaczenie „💥 Breaking” w opisie PR-a, BACKWARD_COMPATIBILITY.md). Pusta sekcja `[Unreleased]` znaczy: nic łamiącego od ostatniego wydania.
- Wpis to nagłówek `### <co się zmienia> (#PR)` i cztery pola, wszystkie obowiązkowe (sprawdza `npm run release:notes -- check`).
- Przy wydaniu `npm run release:notes -- promote X.Y.Z --write` przenosi wpisy pod `## [X.Y.Z] - YYYY-MM-DD` razem z `CHANGELOG.md`, a treść trafia do opisu GitHub Release.
- Wpisów wydanych nie edytujemy (jak migracji); sprostowanie to nowy wpis.

Wzór wpisu (w bloku kodu, więc skrypt go nie czyta):

```md
### Ciasteczko sesji zmienia nazwę z `wm_session` na `wm_sess` (#200)

- **Kogo dotyczy:** każdego zalogowanego użytkownika panelu; gości nie.
- **Co się zmienia:** po wdrożeniu serwer nie rozpoznaje starego ciasteczka, więc wszyscy są wylogowani.
- **Co zrobić:** uprzedzić restauracje o ponownym logowaniu; operator nic nie zmienia w `.env`.
- **Wycofanie:** poprzedni obraz (docs/DEPLOYMENT.md §10, ścieżka A); sesje z nowej wersji znów wygasają.
```

## [Unreleased]

### Status lokalu jest egzekwowany, a slugi `platform` i `org` są zarezerwowane (#237)

- **Kogo dotyczy:** operatora instalacji, w której jakiś lokal ma slug `platform` albo `org` lub status `paused` / `archived` ustawiony wcześniej ręcznie; gości i personelu takiego lokalu. Instalacji bez takich lokali nic nie dotyczy.
- **Co się zmienia:** migracja `Migration20261205110001_platform_staff_and_audit_log` zatrzymuje się bez zmian, gdy lokal używa zarezerwowanego sluga. Lokal `paused` lub `archived` przestaje obsługiwać gości (G15, 403 `restaurant_unavailable`) i panel (403 `restaurant_suspended`); dotąd status był ignorowany.
- **Co zrobić:** przed wdrożeniem uruchomić `docker compose run --rm migrate npm run restaurants:check-reserved` i zmienić slug wskazanego lokalu (unieważnia wydrukowane kody QR, BACKWARD_COMPATIBILITY.md §1); sprawdzić `select slug, status from restaurant where status in ('paused', 'archived')` i świadomie ustawić `active` lokalom, które mają dalej działać (docs/DEPLOYMENT.md §5).
- **Wycofanie:** poprzedni obraz (docs/DEPLOYMENT.md §10.3, ścieżka A, uwaga „Wycofanie poniżej E14 F1”): starszy kod znów ignoruje status, więc lokal wstrzymany byłby publiczny; kolumny i tabela `audit_log` zostają.

## [0.4.0] - 2026-11-27

### Import: kolumna kosztu zakupu nigdy nie jest ceną (#200)

- **Kogo dotyczy:** restauracji, które importują menu lub wina z pliku z kolumną `koszt` albo `cost` (także „Cena zakupu netto”, „Purchase price”, „Cena hurtowa”) w roli ceny; integratora, który wysyła takie pliki; operatora, który ma gotowe szablony importu.
- **Co się zmienia:** taka kolumna jest pomijana z uwagą w podglądzie („Cost columns skipped, never read as a price”). Plik z kolumną „Koszt” zamiast „Cena” daje wiersze bez ceny, do uzupełnienia w podglądzie przed zatwierdzeniem. Dane już zaimportowane się nie zmieniają.
- **Co zrobić:** w plikach, które mają koszt w roli ceny dania, zmienić nagłówek kolumny na „Cena” / „Price” (albo uzupełnić ceny w podglądzie importu); operator nic nie zmienia w `.env`. Szczegóły: `BACKWARD_COMPATIBILITY.md` §6.
- **Wycofanie:** poprzedni obraz (docs/DEPLOYMENT.md §10, ścieżka A); nie ma migracji, więc wycofanie nie dotyka bazy.

## [0.3.0] - 2026-11-16

### Limity żądań na klienta: bez `TRUSTED_PROXY_HOPS` za proxy jeden klient może zablokować wszystkich (#148)

- **Kogo dotyczy:** operatora instalacji wdrożonej **bez** `docker-compose.yml` z repozytorium (inny sposób uruchomienia za reverse proxy); integratora API (nowy kod 429).
- **Co się zmienia:** publiczne API, logowanie oraz wydanie, wyszukanie i oznaczenie kodu polecenia mają limity na klienta i odpowiadają 429 z `Retry-After`; liczniki są w nowej tabeli `rate_limit_bucket` (migracja addytywna). Domyślne `TRUSTED_PROXY_HOPS=0` nie czyta `X-Forwarded-For`, więc za proxy wszyscy klienci dzielą jeden licznik z limitem o połowę niższym i jeden anonimowy klient może na całe okno zablokować tych funkcji wszystkim (start w produkcji ostrzega). Compose ustawia `TRUSTED_PROXY_HOPS=1`. Żadna zmienna nie jest wymagana do startu.
- **Co zrobić:** przed aktualizacją ustawić `TRUSTED_PROXY_HOPS` na dokładną liczbę proxy dopisujących adres do `X-Forwarded-For` (nie więcej; docs/DEPLOYMENT.md §4, §6) i zalecany `RATE_LIMIT_SECRET` (`openssl rand -hex 32`), zastosować migrację (`migrate`, docs/DEPLOYMENT.md §2), po wdrożeniu sprawdzić wiersz „Limity żądań” w §8. Klient API powinien obsłużyć 429 (docs/API_SPECIFICATION.md).
- **Wycofanie:** poprzedni obraz (docs/DEPLOYMENT.md §10, ścieżka A); tabela `rate_limit_bucket` zostaje nieużywana, bo migracja jest addytywna.

### W produkcji serwer nie startuje bez poprawnego `PUBLIC_BASE_URL` (#120)

- **Kogo dotyczy:** operatora każdej instalacji z `NODE_ENV=production` (`npm start`, obraz Docker), niezależnie od `DATA_SOURCE`.
- **Co się zmienia:** brak `PUBLIC_BASE_URL`, adres `http://`, IP, host jednoczłonowy albo nazwa lokalna (`.localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`) zatrzymuje start z kodem 1; wcześniej serwer startował, a kody QR wskazywały zły adres.
- **Co zrobić:** przed aktualizacją ustawić w `.env` publiczny adres `https://` tej instalacji (`.env.example`, docs/DEPLOYMENT.md §4). Tylko do uruchomienia lokalnego lub testu: `ALLOW_LOCAL_BASE_URL=true` (start loguje ostrzeżenie).
- **Wycofanie:** poprzedni obraz (docs/DEPLOYMENT.md §10, ścieżka A); schemat bazy bez zmian. Nie drukuj kodów QR, dopóki adres nie jest docelowy.
