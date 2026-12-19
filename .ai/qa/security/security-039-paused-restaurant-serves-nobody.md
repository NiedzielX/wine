---
id: security-039-paused-restaurant-serves-nobody
area: security
title: "A paused restaurant serves nobody and works again when resumed"
status: automated
spec:
  path: .ai/specs/2026-11-04-platform-admin-and-multi-venue.md
  ac: ["AC3"]
test:
  file: packages/app/tests/e2e/restaurant-suspended.e2e.test.ts
  it: "T-45: a paused restaurant shows G15 to guests, 403 restaurant_unavailable on the public API and restaurant_suspended to its staff, changes no row, and works again when resumed"
---

# security-039-paused-restaurant-serves-nobody: A paused restaurant serves nobody and works again when resumed

## Goal

A restaurant with `status = paused` shows guests only the neutral page G15, closes its public API and its whole dashboard (reads too), records and issues nothing, and is back exactly as it was after it is resumed. The other restaurant is not affected (threat model T-45).

## Given

1. The demo data on PostgreSQL: Halka (active, published) with its Wine Director and general manager, Bistro E2E with its owner and Wine Director.
2. Three published dishes and one active wine of Halka, read from the database.

## When

1. While Halka is active: every guest page (G0, menu in both languages, dish wines, wine, selected wine, table, table result, how it works, the waiter's G9 lookup by dish and by code, G11 table), the three public API routes, a dashboard read, a write and the dashboard page are called.
2. Halka is paused (in F1 the test sets `status` and `status_version` with one SQL update, as the operator's port does; the platform screen comes in F2).
3. The same guest pages and public routes are called; Halka's staff signs in again and calls dashboard reads, writes (wine toggle, publish, invitation) and the dashboard page; the Bistro owner calls Halka's API.
4. Halka is set back to `active` and the first calls are repeated.

## Then

1. Before the pause every call answers 200 and no page shows G15.
2. Paused: every guest page answers 200 with `no-store` and `noindex, nofollow`, shows G15 with the restaurant's name in the guest's language, and shows no dish name, no wine name, no theme of the restaurant and no word "AI".
3. Paused: the three public routes answer 403 `restaurant_unavailable` with `Cache-Control: no-store` and no dish name.
4. Paused: sign-in works and `GET /api/v1/auth/me` shows `restaurantStatus: paused` and `platform: { staff: false }`; every dashboard read and write answers 403 `restaurant_suspended`; the dashboard page answers 403 "Account paused" without menu data; the Bistro owner still gets a plain `forbidden` (no status told to a stranger).
5. Bistro's pairings, team and public menu, and the digest of every table, are the same after the refused calls as before them (no event, no code, no change).
6. Resumed: the guest pages, Halka's pairings payload and public menu are exactly as before the pause, and the dashboard opens.

## Edge cases covered

- The waiter's pages (G9, G11) are closed too, not only the guest pages.
- The status of a restaurant is not revealed to a non-member.

## Data and cleanup

- Snapshot of the database before the file, restored after it.

## Test implementation

[packages/app/tests/e2e/restaurant-suspended.e2e.test.ts](../../../packages/app/tests/e2e/restaurant-suspended.e2e.test.ts): `T-45: a paused restaurant shows G15 to guests, 403 restaurant_unavailable on the public API and restaurant_suspended to its staff, changes no row, and works again when resumed`
