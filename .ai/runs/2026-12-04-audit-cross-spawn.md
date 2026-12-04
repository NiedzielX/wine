---
started: 2026-12-04 18:05
ended: 2026-12-04 18:15
agent: Claude Code
spec: brak — drobna poprawka (bramka audytu)
outcome: success
related: [.ai/runs/2026-12-04-il-padrino-spec.md]
---

# Odblokować bramkę audytu po nowym alercie cross-spawn

## Zadanie
`audit-gate` w jobie `lint` padł na PR #222: nowe alerty `cross-spawn` (GHSA-ghv9-86vm-4v8m krytyczny, GHSA-m6qr-m48x-3xhh wysoki), niezwiązane z PR.

## Przebieg
- Ścieżka: `testkit → testcontainers → archiver → glob → foreground-child → cross-spawn@7.0.6`. Obie luki dotyczą tylko Windows; CI, obraz i Vercel działają na Linuksie, a ścieżka to narzędzia testowe.
- Poprawka 7.1.x wyszła 2026-11-28, czyli jest młodsza niż 14 dni (`AGENTS.md` §1.1). Zamiast łamać tę regułę: jawny wyjątek w `scripts/audit-gate.mjs` z uzasadnieniem i terminem 2026-12-14; po tej dacie podbicie przez `overrides` do 7.1.2 i usunięcie wyjątku.

## Weryfikacja
- `npm run audit:gate`: passed, critical 1 zaakceptowany do 2026-12-14.

## Wynik
Bramka przechodzi. Dług: podbić `cross-spawn` do 7.1.2 po 2026-12-12 (wyjątek wygasa 2026-12-14 i sam zatrzyma build).

## Lekcje
Brak.
