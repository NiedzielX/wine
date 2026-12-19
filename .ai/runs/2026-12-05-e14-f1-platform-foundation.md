---
started: 2026-12-05 11:50
ended:
agent: Claude Code
spec: .ai/specs/2026-11-04-platform-admin-and-multi-venue.md
outcome:
related: []
---

# E14 F1: fundament platformy (staff, status lokalu, audyt, rezerwacja slugów)

## Zadanie
Właściciel (Filip) zlecił implementację fazy F1 zatwierdzonej specyfikacji E14 (AC1–AC7): `app_user.is_staff`, `PlatformPermission` z `canPlatform`/`authorizePlatform`, `Restaurant.status` w domenie i egzekwowanie wobec gościa (G15, 403 `restaurant_unavailable`) i personelu (`RestaurantSuspendedError`, 403 `restaurant_suspended`), `restaurant.status_version`, append-only `audit_log` z portem bez update/delete zapisywanym atomowo ze zmianą, polecenia `platform:grant-staff` / `platform:revoke-staff`, rezerwacja slugów `platform` i `org` z przerwaniem migracji i `restaurants:check-reserved`. Bez UI platformy (F2) i bez tworzenia restauracji (F3). Gałąź `feat/e14-f1-platform-foundation`, PR do `main`, bez merge.

## Przebieg
- Przeczytane: `AGENTS.md`, `CLAUDE.md`, `.ai/lessons.md` i lekcje o auth, błędach domenowych, granicach dostępu, migracjach; specyfikacja; kod `core/auth`, serwisy gościa, `app/server`.
- Spec ustawiony na `in-progress`.

## Weryfikacja

## Wynik

## Lekcje
