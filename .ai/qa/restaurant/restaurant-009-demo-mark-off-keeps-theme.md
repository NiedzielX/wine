---
id: restaurant-009-demo-mark-off-keeps-theme
area: restaurant
title: "After the demo mark is off the theme stays and the page may be indexed"
status: automated
spec:
  path: .ai/specs/2026-12-04-il-padrino-tenant.md
  ac: ["AC8"]
test:
  file: packages/app/tests/e2e/restaurant-theme.e2e.test.ts
  it: "after the demo mark is taken off the theme stays, the mark is BeyondWine and the page may be indexed"
---

# restaurant-009-demo-mark-off-keeps-theme: After the demo mark is off the theme stays and the page may be indexed

## Goal

When the restaurant agrees, the operator takes the demo mark off: the colours stay, the mark becomes BeyondWine and the page may be indexed.

## Given

1. Halka has the Il Padrino theme in demo mode.

## When

1. The operator sets the same theme without the demo date.
2. A guest opens the landing page.

## Then

1. The theme colours are still there.
2. The footer says "BeyondWine", not "DEMO · BeyondWine".
3. The page is not marked noindex.

## Edge cases covered

- Taking the demo mark off does not reset the theme.

## Data and cleanup

- The theme is set on the demo restaurant Halka by the real operator command `npm run restaurant:theme`; the e2e files run one at a time and the test file clears the theme when it ends, so other files see Halka unchanged. Plain HTTP against the built app, no browser.

## Test implementation

[packages/app/tests/e2e/restaurant-theme.e2e.test.ts](../../../packages/app/tests/e2e/restaurant-theme.e2e.test.ts): `after the demo mark is taken off the theme stays, the mark is BeyondWine and the page may be indexed`
