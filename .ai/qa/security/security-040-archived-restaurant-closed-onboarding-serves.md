---
id: security-040-archived-restaurant-closed-onboarding-serves
area: security
title: "An archived restaurant is closed like a paused one; an onboarding one serves"
status: automated
spec:
  path: .ai/specs/2026-11-04-platform-admin-and-multi-venue.md
  ac: ["AC3"]
test:
  file: packages/app/tests/e2e/restaurant-suspended.e2e.test.ts
  it: "T-45: an archived restaurant is closed the same way; an onboarding one serves as before"
---

# security-040-archived-restaurant-closed-onboarding-serves: An archived restaurant is closed like a paused one; an onboarding one serves

## Goal

`archived` closes a restaurant exactly like `paused`; `onboarding` keeps today's behaviour (the published menu is visible, the dashboard works), as the spec decided (Q4, O4).

## Given

1. The demo data on PostgreSQL with Halka published and its Wine Director signed in.

## When

1. Halka is set to `archived`; the landing page, the public menu API and a dashboard read are called.
2. Halka is set to `onboarding`; the same calls are repeated.

## Then

1. Archived: the landing page answers 200 with G15, the public menu 403 `restaurant_unavailable`, the dashboard read 403 `restaurant_suspended`.
2. Onboarding: the public menu answers 200, the landing page shows the menu (no G15), the dashboard read answers 200.

## Edge cases covered

- The test puts Halka back to `active` even when an assertion fails.

## Data and cleanup

- Snapshot of the database before the file, restored after it.

## Test implementation

[packages/app/tests/e2e/restaurant-suspended.e2e.test.ts](../../../packages/app/tests/e2e/restaurant-suspended.e2e.test.ts): `T-45: an archived restaurant is closed the same way; an onboarding one serves as before`
