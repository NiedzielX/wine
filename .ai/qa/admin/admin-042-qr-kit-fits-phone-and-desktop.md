---
id: admin-042-qr-kit-fits-phone-and-desktop
area: admin
title: "QR kit: no sideways scroll on a phone or a desktop"
status: automated
spec:
  path: .ai/specs/2026-11-04-restaurant-operations.md
  ac: ["AC21"]
test:
  file: packages/app/tests/e2e/qr-kit.e2e.test.ts
  it: "AC21: no horizontal page scroll at 390 px and 1440 px for the tent, the sticker sheet and the cards"
---

# admin-042-qr-kit-fits-phone-and-desktop: QR kit: no sideways scroll on a phone or a desktop

## Goal

The print preview of every layout fits the width of a phone and of a desktop screen.

## Given

1. The Wine Director of Halka is signed in.

## When

1. At 390 px and at 1440 px, open the table tent, the sticker sheet with 40 tables and the cards with 2 tables.

## Then

1. Each page shows its layout (“Fold along the dashed line”, “2 pages to print”, “Table 2”) and the page is never wider than the window.

## Edge cases covered

- The longest preview (40 stickers on two sheets) is included.

## Data and cleanup

- Read-only: the test only opens pages; nothing is written to the shared e2e database.

## Test implementation

[packages/app/tests/e2e/qr-kit.e2e.test.ts](../../../packages/app/tests/e2e/qr-kit.e2e.test.ts): `AC21: no horizontal page scroll at 390 px and 1440 px for the tent, the sticker sheet and the cards`
