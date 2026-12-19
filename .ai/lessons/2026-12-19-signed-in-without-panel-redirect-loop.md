---
date: 2026-12-19
updated:
area: admin-ui
status: active
source: .ai/runs/2026-12-19-e14-f1-finish.md
promoted:
---

# Konto z sesją, ale bez panelu, nie może krążyć między `/admin` a logowaniem

## Kontekst
E14 F1 (AC2) daje sesję kontu platformy bez żadnego członkostwa. `/admin` wysyła konto bez lokalu z panelem na `/admin/login?error=no_panel_access`, a strona logowania odsyłała każdego zalogowanego z powrotem na `/admin`: przeglądarka krążyła do `ERR_TOO_MANY_REDIRECTS`. Ten sam stan miała wcześniej osoba zdezaktywowana z żywą sesją (E12 F1: `membershipsOf` zwraca tylko aktywne członkostwa, sesja zostaje).

## Przyczyna
Dwie strony z przekierowaniami, każda poprawna osobno: „zalogowany na stronie logowania → panel” i „brak panelu → logowanie z błędem”. Do F1 nie dało się dostać sesji bez panelu (`NoPanelAccessError` przy logowaniu), więc cykl był niewidoczny w testach.

## Reguła
- Strona, na którą przekierowuje odmowa (`?error=…`), nie odsyła z powrotem tam, skąd odmowa przyszła: pokazuje komunikat (`login/page.tsx`: brak przekierowania przy `error=no_panel_access`).
- Każda nowa droga do sesji (rola, flaga, zaproszenie) sprawdza, dokąd `/admin` wyśle takie konto, aż do strony, która coś renderuje.
- E14 F2 ma wysłać konto staff bez lokalu na `/admin/platform` (R13); do tego czasu widzi komunikat „brak dostępu do panelu”.

## Jak sprawdzić
`packages/app/tests/unit/platform-f1.test.ts`: „a signed-in account without a dashboard … is not sent round in circles” (czerwony przed poprawką: `RedirectSignal` na `/admin`).
