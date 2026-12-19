---
id: guest-023-wine-list-filters-as-links
area: guest
title: "Wine list filters are links; a budget nothing fits offers to clear them"
status: automated
spec:
  path: .ai/specs/2026-11-04-guest-experience-completion.md
  ac: ["AC15", "AC17"]
test:
  file: packages/app/tests/e2e/wine-list.e2e.test.ts
  it: "the filters are links: colour narrows the list and stays open; a budget nothing fits offers to clear the filters"
---

# guest-023-wine-list-filters-as-links: Wine list filters are links; a budget nothing fits offers to clear them

## Goal

The colour, serving and budget filters of the wine list are plain links in the address, and an impossible budget shows an empty list with a way out instead of other wines.

## Given

1. The demo restaurant Halka is published as seeded; no JavaScript runs in the browser.

## When

1. Open the wine list, open "Filters" and tap "Red".
2. Open the wine list with a budget of 1 zł.
3. Tap "Clear filters".

## Then

1. With "Red" the address has the colour, the filters stay open and say "Filters · 1", fewer wines are listed than without a filter, and the only section is the red one.
2. With a budget of 1 zł no wine is listed and the page says "No wine fits your filters" (no closest options are shown).
3. "Clear filters" goes back to the full list in the same session, with as many wines as at first.

## Edge cases covered

- Boundary: a budget below every price gives an empty list, not a relaxed one.

## Data and cleanup

- Read-only: the file changes no data.

## Test implementation

[packages/app/tests/e2e/wine-list.e2e.test.ts](../../../packages/app/tests/e2e/wine-list.e2e.test.ts): `the filters are links: colour narrows the list and stays open; a budget nothing fits offers to clear the filters`
