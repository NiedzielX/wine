---
id: restaurant-007-no-theme-keeps-look-and-shows-brand-mark
area: restaurant
title: "Without a theme the guest page keeps its look and shows the BeyondWine mark"
status: automated
spec:
  path: .ai/specs/2026-12-04-il-padrino-tenant.md
  ac: ["AC5", "AC7"]
test:
  file: packages/app/tests/e2e/restaurant-theme.e2e.test.ts
  it: "without a theme the guest page keeps the Wine Match look and shows the BeyondWine mark, also in the dashboard"
---

# restaurant-007-no-theme-keeps-look-and-shows-brand-mark: Without a theme the guest page keeps its look and shows the BeyondWine mark

## Goal

A restaurant without a theme looks as before; the guest page and the dashboard carry a small BeyondWine mark.

## Given

1. Halka has no theme (the demo seed).

## When

1. A guest opens the landing page of Halka.
2. A sommelier of Halka opens the dashboard.

## Then

1. The guest page footer says "BeyondWine", never "DEMO · BeyondWine".
2. The page has no theme colours and no italic headings; the browser bar colour is the Wine Match bordeaux (#3b0f1c).
3. The page is not marked noindex.
4. The dashboard (status 200) shows "BeyondWine".

## Edge cases covered

- No theme properties at all on the restaurant container (the look is unchanged).

## Data and cleanup

- The theme is set on the demo restaurant Halka by the real operator command `npm run restaurant:theme`; the e2e files run one at a time and the test file clears the theme when it ends, so other files see Halka unchanged. Plain HTTP against the built app, no browser.

## Test implementation

[packages/app/tests/e2e/restaurant-theme.e2e.test.ts](../../../packages/app/tests/e2e/restaurant-theme.e2e.test.ts): `without a theme the guest page keeps the Wine Match look and shows the BeyondWine mark, also in the dashboard`
