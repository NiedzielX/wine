---
id: restaurant-008-demo-restaurant-theme-demo-mark-noindex
area: restaurant
title: "A restaurant in demo mode has its colours, the DEMO mark and is not indexed"
status: automated
spec:
  path: .ai/specs/2026-12-04-il-padrino-tenant.md
  ac: ["AC5", "AC8"]
test:
  file: packages/app/tests/e2e/restaurant-theme.e2e.test.ts
  it: "a restaurant in demo mode has its colours, italic headings, the DEMO mark in both languages and is not indexed"
---

# restaurant-008-demo-restaurant-theme-demo-mark-noindex: A restaurant in demo mode has its colours, the DEMO mark and is not indexed

## Goal

A restaurant shown as a demo before it agrees has its own colours, the mark "DEMO · BeyondWine" and stays out of search engines.

## Given

1. The operator set the Il Padrino theme on Halka with a demo date.

## When

1. A guest opens the landing page in English and in Polish, and the menu page.

## Then

1. Every page uses the darkened dusty blue accent (#3f6878) and the graphite header (#2b2e38), with italic headings.
2. The footer says "DEMO · BeyondWine" in both languages.
3. The browser bar colour is the graphite header.
4. Every page has robots "noindex, nofollow".

## Edge cases covered

- Both languages and a second page of the same restaurant, not only the landing page.

## Data and cleanup

- The theme is set on the demo restaurant Halka by the real operator command `npm run restaurant:theme`; the e2e files run one at a time and the test file clears the theme when it ends, so other files see Halka unchanged. Plain HTTP against the built app, no browser.

## Test implementation

[packages/app/tests/e2e/restaurant-theme.e2e.test.ts](../../../packages/app/tests/e2e/restaurant-theme.e2e.test.ts): `a restaurant in demo mode has its colours, italic headings, the DEMO mark in both languages and is not indexed`
