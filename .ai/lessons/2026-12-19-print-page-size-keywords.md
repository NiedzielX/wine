---
date: 2026-12-19
updated:
area: admin-ui
status: active
source: .ai/runs/2026-12-19-e19-f4-qr-kit.md
promoted:
---

# Rozmiar papieru w `@page` podawaj słowem z CSS albo w milimetrach; sprawdzaj go w PDF, nie na ekranie

## Kontekst
Zestaw QR (A29) ma trzy formaty: A4 w poziomie, A4 i A6. `@page qr-card { size: A6 }` dawał w Chromium PDF w formacie Letter (216 × 279 mm), bez ostrzeżenia. W podglądzie `emulateMedia({ media: 'print' })` wszystko wyglądało poprawnie, bo emulacja mediów nie stosuje `@page`.

## Przyczyna
CSS Paged Media zna tylko słowa A5, A4, A3, B5, B4, JIS-B5, JIS-B4, letter, legal, ledger. Nieznane słowo unieważnia deklarację `size` i przeglądarka bierze domyślny papier. Druga pułapka: zwykły (bez warstwy) arkusz CSS strony wygrywa z klasami Tailwind 4 (`@layer utilities`), więc `display: block` w `@media print` zniósł `print:hidden` na arkuszach.

## Reguła
- Formaty spoza listy (A6, wizytówki, naklejki) zapisuj w milimetrach: `size: 105mm 148mm`.
- Różne formaty na jednej stronie panelu rób nazwanymi stronami (`@page qr-tent { … }` + `page: qr-tent` na arkuszu): reguła działa tylko na swoich elementach, więc nie przecieka na inne strony panelu, na których plik CSS zostaje po nawigacji klienta.
- We własnym CSS strony nie ustawiaj `display` na elementach, które ukrywa klasa `print:hidden` (albo inna klasa Tailwind): własny CSS bez warstwy zawsze wygrywa.
- `lg:grid` układu panelu działa też na wydruku A4 w poziomie (1123 px > 1024 px): ukryty pasek boczny przesuwa treść do pierwszej kolumny 248 px. `AdminShell` ma `print:block`.

## Jak sprawdzić
Playwright: `page.pdf({ preferCSSPageSize: true })`, potem `/MediaBox` w PDF (liczba stron i rozmiar w mm) albo `pdftoppm -png` i obejrzenie strony. Skrypt z tego przebiegu: log `.ai/runs/2026-12-19-e19-f4-qr-kit.md`, sekcja Weryfikacja.
