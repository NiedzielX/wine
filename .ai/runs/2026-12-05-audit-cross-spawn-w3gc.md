---
started: 2026-12-05 11:20
ended: 2026-12-05 11:25
agent: Claude Code
spec: brak — wyjątek w bramce audytu (kontynuacja .ai/runs/2026-12-04-audit-cross-spawn.md)
outcome: success
related: [.ai/runs/2026-12-04-audit-cross-spawn.md]
---

# Trzecia podatność cross-spawn w istniejącym wyjątku audit-gate

## Zadanie
Job `lint` na PR #228 padł na `audit:gate`: nowa podatność `GHSA-w3gc-668g-rf8f` (cross-spawn, command injection na Windows, gdy polecenie nie jest zwykłą nazwą programu; `>=7.0.0 <7.1.1`), spoza wyjątku z #223. Pada każda gałąź, nie tylko ta.

## Przebieg
- Ta sama ścieżka co dwie zaakceptowane podatności: testkit → testcontainers → archiver → glob → foreground-child → cross-spawn@7.0.6; tylko Windows, narzędzia testowe, CI i obraz na Linuksie.
- Poprawka 7.1.1 opublikowana 2026-11-28 (młodsza niż 14 dni, AGENTS.md §1.1). Dopisana do tego samego wyjątku, termin bez zmian (2026-12-14); bump do 7.1.2 przez overrides po 2026-12-12 usuwa cały wpis.

## Weryfikacja
- `npm run audit:gate`: passed (critical 1, zaakceptowane trzy GHSA do 2026-12-14).

## Wynik
Bramka przechodzi. Dług bez zmian: bump cross-spawn do 7.1.2 po 2026-12-12.

## Lekcje
Brak.
