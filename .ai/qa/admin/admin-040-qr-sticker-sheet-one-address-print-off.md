---
id: admin-040-qr-sticker-sheet-one-address-print-off
area: admin
title: "QR kit: 24 stickers with one guest address, printing off for a local address"
status: automated
spec:
  path: .ai/specs/2026-11-04-restaurant-operations.md
  ac: ["AC17", "AC18"]
test:
  file: packages/app/tests/e2e/qr-kit.e2e.test.ts
  it: "AC17, AC18: the sticker sheet has 24 stickers with one guest address and no table in it, and printing is off for a local address"
---

# admin-040-qr-sticker-sheet-one-address-print-off: QR kit: 24 stickers with one guest address, printing off for a local address

## Goal

The sticker sheet carries the same guest address 24 times, and while that address only works on the server's own machine the print button is switched off with the reason next to it.

## Given

1. The app runs without PUBLIC_BASE_URL (codes point to http://localhost:3000).
2. The Wine Director of Halka is signed in; the screen is 1440 px wide.

## When

1. Open the QR page with the sticker layout.

## Then

1. The page says “A4 sheet of 24 stickers”.
2. There are exactly 24 stickers, each for http://localhost:3000/r/halka; the code image is the same for all and its address names no table.
3. The print button is disabled.
4. A red alert explains the address cannot be opened by a guest's phone and ends “Printing is switched off until then.”

## Edge cases covered

- Printing is off for the default address (negative case of R17). The enabled print button with a public address is covered by the unit test `qr-kit-pages-public.test.ts`, because the e2e server has no public address.

## Data and cleanup

- Read-only: the test only opens pages; nothing is written to the shared e2e database.

## Test implementation

[packages/app/tests/e2e/qr-kit.e2e.test.ts](../../../packages/app/tests/e2e/qr-kit.e2e.test.ts): `AC17, AC18: the sticker sheet has 24 stickers with one guest address and no table in it, and printing is off for a local address`
