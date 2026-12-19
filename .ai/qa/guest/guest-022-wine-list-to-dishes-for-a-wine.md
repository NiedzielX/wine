---
id: guest-022-wine-list-to-dishes-for-a-wine
area: guest
title: "From the wine list to the dishes for a wine, without JavaScript"
status: automated
spec:
  path: .ai/specs/2026-11-04-guest-experience-completion.md
  ac: ["AC13", "AC15", "AC17"]
test:
  file: packages/app/tests/e2e/wine-list.e2e.test.ts
  it: "G0 → wine list → dishes for a wine → G7 for that dish, in one session, with the sommelier’s pair first"
---

# guest-022-wine-list-to-dishes-for-a-wine: From the wine list to the dishes for a wine, without JavaScript

## Goal

A guest who starts from the wine finds the restaurant's wine list, sees which dishes a wine goes with (the sommelier's pairs first, with the seal) and reaches the wine page for one of those dishes.

## Given

1. The demo restaurant Halka is published as seeded; nobody is signed in; no JavaScript runs in the browser.

## When

1. Open the restaurant's start page with a session in the address.
2. Tap "See the wine list".
3. Tap "What does it go with?" under a wine that has a sommelier's pair.
4. Open "How do we choose these dishes?".
5. Tap the first dish.

## Then

1. The start page has the card "Starting with the wine?" and its link carries the session.
2. The wine list is headed "Wine list", lists more than five wines, and its filters are closed.
3. The dishes page is headed "Goes with", the address keeps the session, and the first dish is a sommelier's pair (the primary one when the wine is some dish's primary wine) with the "Sommelier’s pairing" seal; every sommelier pair has the seal, no engine dish has it, and the sommelier's pairs come before the others.
4. No restaurant's pick label appears on the dishes page.
5. The explanation opens without a script and says a dish the sommelier ruled out is never shown.
6. The dish opens the wine page for that dish, with "Choose this wine" and the link back to the dishes for the wine.

## Edge cases covered

- The page works with every script request blocked (no client router).

## Data and cleanup

- Read-only: the file changes no data. The wine is chosen from what the pages render (the first wine whose dishes page has a seal).

## Test implementation

[packages/app/tests/e2e/wine-list.e2e.test.ts](../../../packages/app/tests/e2e/wine-list.e2e.test.ts): `G0 → wine list → dishes for a wine → G7 for that dish, in one session, with the sommelier’s pair first`
