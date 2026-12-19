---
id: guest-024-dishes-page-404-for-inactive-foreign-unknown-wine
area: guest
title: "The dishes page answers 404 for an inactive, a foreign and an unknown wine"
status: automated
spec:
  path: .ai/specs/2026-11-04-guest-experience-completion.md
  ac: ["AC15"]
test:
  file: packages/app/tests/e2e/wine-list.e2e.test.ts
  it: "an inactive wine, a wine under another restaurant’s address and an unknown wine answer 404 on the dishes page"
---

# guest-024-dishes-page-404-for-inactive-foreign-unknown-wine: The dishes page answers 404 for an inactive, a foreign and an unknown wine

## Goal

The dishes for a wine are shown only for an active wine of the restaurant in the address; anything else is "not found".

## Given

1. The demo restaurant Halka has an inactive wine; the second restaurant Bistro E2E exists.

## When

1. Ask for the dishes of an active Halka wine under Halka.
2. Ask for the dishes of the inactive Halka wine, of the active Halka wine under Bistro E2E's address, of an unknown id and of an id that is not a UUID.
3. Open the inactive wine's dishes page in the browser.

## Then

1. The active wine under its own restaurant answers 200 (positive control).
2. Every other address answers 404.
3. The browser shows "This menu isn’t available".

## Edge cases covered

- Negative: another restaurant's address cannot show a Halka wine.
- An id that is not a UUID is "not found", not an error.

## Data and cleanup

- Read-only: the ids are read from the database; nothing is written. Requests carry the synthetic traffic header, so no usage events are written.

## Test implementation

[packages/app/tests/e2e/wine-list.e2e.test.ts](../../../packages/app/tests/e2e/wine-list.e2e.test.ts): `an inactive wine, a wine under another restaurant’s address and an unknown wine answer 404 on the dishes page`
