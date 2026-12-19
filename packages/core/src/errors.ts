/** Domain errors. Services throw these; the app turns them into messages or HTTP codes. */
export class DomainError extends Error {
  constructor(readonly code: string, message: string, readonly fields?: Record<string, string>) {
    super(message);
    // A literal, never `new.target.name`: production builds minify class names, and callers recognise errors by name.
    this.name = 'DomainError';
  }
}

export class NotFoundError extends DomainError {
  /** `code` and `message` name a more specific absence (e.g. `opportunity_not_dismissed`); by default `not_found`. */
  constructor(what: string, code = 'not_found', message = `${what} not found.`) {
    super(code, message);
    this.name = 'NotFoundError';
  }
}

/** Input that breaks a business rule (a note that is too long, deleting an engine pairing, …). */
export class ValidationError extends DomainError {
  constructor(code: string, message: string, fields?: Record<string, string>) {
    super(code, message, fields);
    this.name = 'ValidationError';
  }
}

/** The caller may not do this (a role without the permission). */
export class ForbiddenError extends DomainError {
  constructor(message = 'You do not have permission to do this.') {
    super('forbidden', message);
    this.name = 'ForbiddenError';
  }
}

/** Wrong e-mail or password, or a temporarily locked account — deliberately one message for all three. */
export class InvalidCredentialsError extends DomainError {
  constructor() {
    super('invalid_credentials', 'The e-mail or password is incorrect, or the account is temporarily locked.');
    this.name = 'InvalidCredentialsError';
  }
}

/** The password is right but no restaurant has given this user access to the dashboard (e.g. a waiter). */
export class NoPanelAccessError extends DomainError {
  constructor() {
    super('no_panel_access', 'This account has no access to the dashboard.');
    this.name = 'NoPanelAccessError';
  }
}

/** Sign-in is switched off on the public demo instance (spec 2026-11-04-sales-demo-and-roi-calculator, Q5, R9): there are no accounts to sign in to. */
export class ShowcaseReadOnlyError extends DomainError {
  constructor() {
    super('showcase_read_only', 'This demo is read-only: signing in is switched off.');
    this.name = 'ShowcaseReadOnlyError';
  }
}

/** The record was changed by someone else since the caller read it. */
export class VersionConflictError extends DomainError {
  constructor() {
    super('version_conflict', 'This item was changed by someone else a moment ago. Reload to see the latest version.');
    this.name = 'VersionConflictError';
  }
}

/** The change would leave the restaurant without an active owner (spec E12 F1, Q7, AC23). */
export class LastOwnerError extends DomainError {
  constructor() {
    super('last_owner', 'A restaurant must keep at least one active owner.');
    this.name = 'LastOwnerError';
  }
}

/** The caller's role may not do this to that person or grant that role (a manager and an owner, spec E12 Q7). */
export class TeamHierarchyError extends DomainError {
  constructor(message = 'Your role may not change this person or grant this role.') {
    super('team_hierarchy', message);
    this.name = 'TeamHierarchyError';
  }
}

/** Nobody changes their own role or deactivates themselves (spec E12 Q7). */
export class SelfChangeError extends DomainError {
  constructor() {
    super('self_change', 'You cannot change your own role or deactivate yourself.');
    this.name = 'SelfChangeError';
  }
}

/** A data-store invariant would be broken (e.g. two primary pairings for one dish). */
export class InvariantError extends DomainError {
  constructor(code: string, message: string) {
    super(code, message);
    this.name = 'InvariantError';
  }
}

/**
 * A one-time link (invitation, later a password reset) that does not work: unknown, already used, revoked, expired, or its
 * inviter may no longer stand behind it. ONE answer for all of them, so a link cannot be probed (spec E12 R4, AC7).
 */
export class InvalidTokenError extends DomainError {
  constructor() {
    super('invalid_token', 'This link is not valid any more.');
    this.name = 'InvalidTokenError';
  }
}

/** The e-mail already belongs to a person of this restaurant (active or deactivated): the inviter sees the team list, so this is no leak (spec E12 R4, AC24). */
export class AlreadyMemberError extends DomainError {
  constructor() {
    super('already_member', 'This person is already in the team of this restaurant.');
    this.name = 'AlreadyMemberError';
  }
}

/**
 * The restaurant is paused or archived (spec 2026-11-04-platform-admin-and-multi-venue, R6): its staff may still sign in,
 * but the whole dashboard and API of that restaurant, reads included, answer 403 `restaurant_suspended`.
 */
export class RestaurantSuspendedError extends DomainError {
  constructor() {
    super('restaurant_suspended', 'This restaurant’s account is paused. Contact support.');
    this.name = 'RestaurantSuspendedError';
  }
}
