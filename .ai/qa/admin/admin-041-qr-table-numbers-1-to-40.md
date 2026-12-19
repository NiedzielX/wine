---
id: admin-041-qr-table-numbers-1-to-40
area: admin
title: "QR kit: table numbers 1 to 40, 41 refused"
status: automated
spec:
  path: .ai/specs/2026-11-04-restaurant-operations.md
  ac: ["R18"]
test:
  file: packages/app/tests/e2e/qr-kit.e2e.test.ts
  it: "table numbers: 41 is refused with a message and no labels; 3 gives three cards labelled Table 1 to Table 3"
---

# admin-041-qr-table-numbers-1-to-40: QR kit: table numbers 1 to 40, 41 refused

## Goal

Table numbers are printed as text next to the code, one copy per table, up to 40; a wrong number is refused in words and prints no labels.

## Given

1. The Wine Director of Halka is signed in.

## When

1. Open the card layout with 41 tables.
2. Open the card layout with 3 tables.

## Then

1. 41: “Check the number of tables” is shown, the field still says 41, no table label appears.
2. 3: three cards, labelled “Table 1”, “Table 2”, “Table 3”, every one with the same guest address http://localhost:3000/r/halka.

## Edge cases covered

- Boundary above the limit (41). The limit itself (40) and 0, fractions, words are covered by the unit tests `qr-kit.test.ts` and `qr-kit-pages.test.ts`.

## Data and cleanup

- Read-only: the test only opens pages; nothing is written to the shared e2e database.

## Test implementation

[packages/app/tests/e2e/qr-kit.e2e.test.ts](../../../packages/app/tests/e2e/qr-kit.e2e.test.ts): `table numbers: 41 is refused with a message and no labels; 3 gives three cards labelled Table 1 to Table 3`
