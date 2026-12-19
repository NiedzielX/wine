import type { AuthEvent, AuthUser, Invitation, Membership, MembershipStatus, Role, SessionRecord, TeamMember } from '../auth/types';
import { assertMayInvite, assertPlatformMayInvite, invitationStillValid } from '../auth/invitation-rules';
import type { DemoDataset } from '../demo/dataset';
import type { Dish, DishProfile, EntityStatus, GuestInteraction, OpportunityDismissal, PairCodeStats, Pairing, RecommendationCodeRecord, Restaurant, RestaurantSettings, Wine, WineProfile } from '../domain/types';
import { assertChangeEvents, assertInvitationEvent, assertValidAuthEvent, authEventLimit } from '../auth/audit-rules';
import { assertChangeAllowed, assertKeepsAnOwner } from '../auth/team-rules';
import { AlreadyMemberError, ForbiddenError, InvalidTokenError, InvariantError, NotFoundError, ValidationError, VersionConflictError } from '../errors';
import type { AcceptInvitation, AcceptedInvitation, CreateInvitation, InvitationPreview, InvitationRepository, RevokeInvitation } from '../ports/invitations';
import type { AuthAuditRepository, AuthEventFilter, TeamChange, TeamRepository } from '../ports/team';
import type { AuditEntry, AuditLogFilter, AuditLogRepository, PlatformWriteRepository, RestaurantStatusChange } from '../ports/platform';
import { assertRestaurantStatusEntry, assertStaffEntry, auditLimit, auditMatches, auditOrder } from '../services/platform/audit-log';
import { currentContent, readContentSnapshot, sameTranslations, type DishTranslations, type WineTranslations } from '../i18n/content';
import { profileVersion } from '../services/catalog/profile-rules';
import { assertDishUnique, assertWineUnique, nextListNumber, checkFieldsVersion, dishFieldsOf, dishFieldsVersion, dishVisibilityVersion, wineFieldsOf, wineFieldsVersion } from '../services/catalog/catalog-edit-rules';
import { picksVersion } from '../services/picks/picks-rules';
import { buildSnapshot, readSnapshot, type PublishedVersionRecord } from '../services/publishing/snapshot';
import type { ImportJob } from '../import/types';
import type { AuthRepository } from '../ports/auth';
import type { CatalogImportPlan, ImportPlan, ImportRepository, SalesImportPlan } from '../ports/import';
import type { AppendLaunchDayInput, ProofLaunchEntry, ProofLaunchRepository } from '../ports/proof';
import type { MarkedCheckTotals, SalesRepository } from '../ports/sales';
import { checkLaunchAppend } from '../services/proof/launch-rules';
import { aggregateChecks } from '../services/sales/sales-kpis';
import type { CheckKey, SalesPeriod, SalesRecord } from '../services/sales/types';
import type {
  CatalogEditRecord, CatalogEditRepository, CatalogWriteRepository, DishFields, WineFields,
  ContentWriteRepository, DecisionRecord, PickEditRecord, PickRecord, PicksRepository, SetPickInput, ProfileEditRecord, ProfileWriteRepository, DishRepository, GuestInteractionInput, GuestInteractionRepository, OpportunityDismissalRepository, RecommendationCodeInput, RecommendationCodeRepository, ServiceDayPeriod, PairingChangeSet, PairingRepository, PairingWriteRepository, PublishedVersionInfo, PublishInput,
  PublishRepository, Repositories, RestaurantContent, RestaurantDetails, RestaurantRepository, RestaurantWriteRepository, UsageTotals, PairingStat, PairingStatSource, WineRepository, WineWriteRepository
} from '../ports/repositories';

/** A published version as stored: immutable, like the `published_version` row. */
type StoredVersion = PublishedVersionRecord;

const isReviewed = (p: Pairing) => p.status === 'approved' || p.status === 'modified';
/** What a published version keeps: the decisions guests need (reviewed and rejected pairings). */
const publishable = (p: Pairing) => isReviewed(p) || p.status === 'rejected';
const copy = <T>(x: T): T => structuredClone(x);

/** A membership as the store keeps it: the principal's view plus the team fields (spec E12 R2). */
/** A membership row. The restaurant's status is not stored here: `membershipsOf` reads it from the restaurant at every request. */
export interface StoredMembership extends Omit<Membership, 'restaurantStatus'> {
  userId: string;
  membershipId: string;
  status: MembershipStatus;
  version: number;
  createdAt: string;
  deactivatedAt: string | null;
  deactivatedBy: string | null;
}

/** An `auth_token` row of kind `invite`: only the hash of the token is kept. */
export interface StoredInvitation {
  id: string;
  restaurantId: string;
  email: string;
  role: Role;
  tokenHash: string;
  /** made by `inviteOwner` (E14): the inviter is a platform account, judged by the platform rule at every use */
  platform: boolean;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

interface StoredCode { restaurantId: string; id: string; record: RecommendationCodeRecord; confirmedBy: string | null }

/** A sales line as `sales_record` keeps it: the line plus its restaurant, its import and when it was replaced. */
interface StoredSalesLine extends SalesRecord {
  restaurantId: string;
  importJobId: string;
  replacedAt: string | null;
  replacedByJobId: string | null;
}

/** In-memory data store. Tenant-scoped like the database: every record belongs to one restaurant. */
export class MemoryStore {
  readonly restaurants: Restaurant[] = [];
  readonly dishes = new Map<string, Dish[]>();
  readonly wines = new Map<string, Wine[]>();
  readonly pairings = new Map<string, Pairing[]>();
  readonly versions = new Map<string, StoredVersion[]>();
  readonly decisions: Array<DecisionRecord & { restaurantId: string }> = [];
  /** the profile audit trail, oldest first (spec 2026-11-04-panel-completion, R5) */
  readonly profileEdits: Array<ProfileEditRecord & { restaurantId: string }> = [];
  /** the catalog audit trail, oldest first (spec 2026-11-16-catalog-field-editing, R10) */
  readonly catalogEdits: Array<CatalogEditRecord & { restaurantId: string }> = [];
  /** the restaurants' picks (the working set); the demo data has none */
  readonly picks: Array<PickRecord & { restaurantId: string }> = [];
  /** the picks history, oldest first */
  readonly pickEdits: Array<PickEditRecord & { restaurantId: string }> = [];
  /** the launch day log of the results report, oldest first (the demo data has none) */
  readonly proofLaunch: Array<ProofLaunchEntry & { restaurantId: string }> = [];
  readonly users: AuthUser[] = [];
  readonly memberships: StoredMembership[] = [];
  /** the authentication trail, oldest first */
  readonly authEvents: AuthEvent[] = [];
  /** invitations by one-time link (`auth_token`, kind invite), oldest first */
  readonly invitations: StoredInvitation[] = [];
  readonly sessions: SessionRecord[] = [];
  readonly importJobs: ImportJob[] = [];
  /** ignored opportunities per restaurant, keyed by the opportunity key (a client-chosen string: a Map, never a plain object) */
  readonly dismissals = new Map<string, Map<string, OpportunityDismissal>>();
  /** usage events, oldest first; capped at `MAX_MEMORY_GUEST_EVENTS` (the oldest go first) */
  readonly guestInteractions: Array<GuestInteractionInput & { restaurantId: string }> = [];
  /** recommendation codes, oldest first; capped at `MAX_MEMORY_RECOMMENDATION_CODES` (the oldest go first) */
  readonly recommendationCodes: StoredCode[] = [];
  /** imported sales lines (the demo data has none); replaced lines stay, marked with `replacedAt` */
  readonly salesLines: StoredSalesLine[] = [];
  /** the platform trail, oldest first (spec 2026-11-04-platform-admin-and-multi-venue, R12): appended, never changed */
  readonly auditLog: AuditEntry[] = [];
  /** `restaurant.status_version` per restaurant id; absent = 1, like the column's default */
  readonly statusVersions = new Map<string, number>();

  static from(...datasets: DemoDataset[]): MemoryStore {
    const s = new MemoryStore();
    for (const d of datasets) {
      const id = d.restaurant.id;
      s.restaurants.push(copy(d.restaurant));
      s.dishes.set(id, copy(d.dishes));
      s.wines.set(id, copy(d.wines));
      for (const u of d.users) {
        s.users.push({ id: u.id, email: u.email, name: u.name, passwordHash: u.passwordHash, failedAttempts: 0, lockedUntil: null, lastLoginAt: null, isStaff: false });
        s.memberships.push({
          userId: u.id, membershipId: u.membershipId, restaurantId: id, restaurantSlug: d.restaurant.slug, restaurantName: d.restaurant.name, role: u.role,
          status: 'active', version: 1, createdAt: '2026-10-01T08:00:00.000Z', deactivatedAt: null, deactivatedBy: null
        });
      }
      const pairings = copy(d.pairings).map((p) => ({ ...p, version: 1 }));
      s.pairings.set(id, pairings);
      // version 1 is the state the demo restaurant was published in (schema 2, like the demo seeder)
      s.versions.set(id, [{
        info: { id: `${id}:v1`, number: 1, changesCount: 0, publishedBy: d.restaurant.wineDirector, publishedAt: d.restaurant.publishedAt ?? '1970-01-01T00:00:00.000Z' },
        snapshot: buildSnapshot({ restaurant: d.restaurant, dishes: d.dishes, wines: d.wines, pairings, picks: [] })
      }]);
    }
    return s;
  }

  latest(restaurantId: string): StoredVersion | undefined {
    const v = this.versions.get(restaurantId) ?? [];
    return v[v.length - 1];
  }
}

export class MemoryRestaurantRepository implements RestaurantRepository {
  constructor(private readonly store: MemoryStore) {}
  async findBySlug(slug: string) {
    const r = this.store.restaurants.find((x) => x.slug === slug);
    return r ? copy(r) : null;
  }
}

export class MemoryDishRepository implements DishRepository {
  constructor(private readonly store: MemoryStore) {}
  async findById(restaurantId: string, dishId: string) {
    const d = (this.store.dishes.get(restaurantId) ?? []).find((x) => x.id === dishId);
    return d ? copy(d) : null;
  }
  async listByRestaurant(restaurantId: string, opts: { statuses?: EntityStatus[] } = {}) {
    return copy((this.store.dishes.get(restaurantId) ?? []).filter((d) => !opts.statuses || opts.statuses.includes(d.status)));
  }
}

export class MemoryWineRepository implements WineRepository {
  constructor(private readonly store: MemoryStore) {}
  async findById(restaurantId: string, wineId: string) {
    const w = (this.store.wines.get(restaurantId) ?? []).find((x) => x.id === wineId);
    return w ? copy(w) : null;
  }
  async listByRestaurant(restaurantId: string, opts: { activeOnly?: boolean } = {}) {
    return copy((this.store.wines.get(restaurantId) ?? []).filter((w) => !opts.activeOnly || w.active));
  }
}

export class MemoryPairingRepository implements PairingRepository {
  constructor(private readonly store: MemoryStore) {}
  async findById(restaurantId: string, pairingId: string) {
    const p = (this.store.pairings.get(restaurantId) ?? []).find((x) => x.id === pairingId);
    return p ? copy(p) : null;
  }
  async listByRestaurant(restaurantId: string) {
    return copy(this.store.pairings.get(restaurantId) ?? []);
  }
  async listByDish(restaurantId: string, dishId: string) {
    return copy((this.store.pairings.get(restaurantId) ?? []).filter((p) => p.dishId === dishId));
  }
  async listPublishedByRestaurant(restaurantId: string) {
    const v = this.store.latest(restaurantId);
    return v ? readSnapshot(v.snapshot).pairings : copy((this.store.pairings.get(restaurantId) ?? []).filter(publishable));
  }
  async listPublishedByDish(restaurantId: string, dishId: string) {
    return (await this.listPublishedByRestaurant(restaurantId)).filter((p) => p.dishId === dishId);
  }
  async listDecisions(restaurantId: string, filter: { pairingId?: string; dishId?: string } = {}, limit = 50) {
    return this.store.decisions
      .filter((d) => d.restaurantId === restaurantId && (!filter.pairingId || d.pairingId === filter.pairingId) && (!filter.dishId || d.dishId === filter.dishId))
      .map(({ restaurantId: _r, ...d }) => copy(d))
      .reverse()
      .slice(0, limit);
  }
}

export class MemoryPairingWriteRepository implements PairingWriteRepository {
  constructor(private readonly store: MemoryStore) {}

  async commit(restaurantId: string, changes: PairingChangeSet): Promise<void> {
    const current = this.store.pairings.get(restaurantId);
    if (!current) throw new NotFoundError('Restaurant');
    // work on a copy: the store changes only if every step and the final invariants hold
    const work = copy(current);
    for (const op of changes.ops) {
      if (op.kind === 'create') {
        work.push({ ...copy(op.pairing), dirty: true, version: 1 });
        continue;
      }
      const i = work.findIndex((p) => p.id === op.id);
      if (i < 0) throw new NotFoundError('Pairing');
      if (op.expectedVersion !== undefined && work[i].version !== op.expectedVersion) throw new VersionConflictError();
      if (op.kind === 'delete') {
        work.splice(i, 1);
      } else {
        Object.assign(work[i], op.patch, { dirty: true, version: (work[i].version ?? 1) + 1 });
      }
    }
    assertInvariants(work);
    this.store.pairings.set(restaurantId, work);
    for (const d of changes.decisions) this.store.decisions.push({ ...copy(d), restaurantId });
  }

  async addSuggestions(restaurantId: string, pairings: Pairing[]): Promise<number> {
    const list = this.store.pairings.get(restaurantId);
    if (!list) throw new NotFoundError('Restaurant');
    const taken = new Set(list.map((p) => `${p.dishId}:${p.wineId}`));
    let added = 0;
    for (const p of pairings) {
      const key = `${p.dishId}:${p.wineId}`;
      if (taken.has(key)) continue;
      taken.add(key);
      list.push({ ...copy(p), status: 'suggested', role: null, rank: null, dirty: false, version: 1 });
      added++;
    }
    return added;
  }
}

/** The same two rules the database enforces with unique indexes. */
function assertInvariants(pairings: Pairing[]): void {
  const primary = new Set<string>();
  const pairs = new Set<string>();
  for (const p of pairings) {
    const key = `${p.dishId}:${p.wineId}`;
    if (pairs.has(key)) throw new InvariantError('duplicate_pairing', 'A dish and a wine can be paired only once.');
    pairs.add(key);
    if (isReviewed(p) && p.role === 'primary') {
      if (primary.has(p.dishId)) throw new InvariantError('multiple_primary', 'A dish can have only one primary pairing.');
      primary.add(p.dishId);
    }
  }
}

export class MemoryWineWriteRepository implements WineWriteRepository {
  constructor(private readonly store: MemoryStore) {}
  async setActive(restaurantId: string, wineId: string, active: boolean) {
    const w = (this.store.wines.get(restaurantId) ?? []).find((x) => x.id === wineId);
    if (!w) return null;
    w.active = active;
    return copy(w);
  }
}

export class MemoryRestaurantWriteRepository implements RestaurantWriteRepository {
  constructor(private readonly store: MemoryStore) {}
  async updateSettings(restaurantId: string, settings: RestaurantSettings) {
    const r = this.store.restaurants.find((x) => x.id === restaurantId);
    if (!r) throw new NotFoundError('Restaurant');
    r.settings = { ...settings };
  }

  async updateDetails(restaurantId: string, details: RestaurantDetails) {
    const r = this.store.restaurants.find((x) => x.id === restaurantId);
    if (!r) throw new NotFoundError('Restaurant');
    if (this.store.restaurants.some((x) => x.id !== restaurantId && x.slug === details.slug)) throw new InvariantError('slug_taken', 'Another restaurant already uses this address name.');
    Object.assign(r, details);
    // memberships carry a copy of the restaurant's slug and name (the database joins them instead)
    for (const m of this.store.memberships) if (m.restaurantId === restaurantId) { m.restaurantSlug = details.slug; m.restaurantName = details.name; }
  }
}

export class MemoryPublishRepository implements PublishRepository {
  constructor(private readonly store: MemoryStore) {}

  async latest(restaurantId: string) {
    const v = this.store.latest(restaurantId);
    return v ? { ...v.info } : null;
  }

  async effective(restaurantId: string) {
    const v = this.store.latest(restaurantId);
    return v ? copy(v) : null;
  }

  async pendingPairingChanges(restaurantId: string) {
    const since = this.store.latest(restaurantId)?.info.publishedAt ?? '';
    return new Set(this.store.decisions.filter((d) => d.restaurantId === restaurantId && d.at > since).map((d) => d.pairingId)).size;
  }

  async publishedContent(restaurantId: string) {
    const v = this.store.latest(restaurantId);
    if (v) return readContentSnapshot(v.snapshot.content);
    const r = this.store.restaurants.find((x) => x.id === restaurantId);
    return r ? currentContent(r, this.store.dishes.get(restaurantId) ?? [], this.store.wines.get(restaurantId) ?? []) : readContentSnapshot(null);
  }

  async publish(restaurantId: string, input: PublishInput) {
    const pairings = this.store.pairings.get(restaurantId);
    const restaurant = this.store.restaurants.find((r) => r.id === restaurantId);
    if (!pairings || !restaurant) throw new NotFoundError('Restaurant');
    const latest = this.store.latest(restaurantId)?.info.number ?? 0;
    if (input.expectedLatest !== undefined && input.expectedLatest !== latest) throw new VersionConflictError();
    const dishes = this.store.dishes.get(restaurantId) ?? [];
    const drafts = dishes.filter((d) => d.status === 'draft');
    const info: PublishedVersionInfo = {
      id: input.id, number: latest + 1,
      changesCount: (await this.pendingPairingChanges(restaurantId)) + drafts.length + (input.contentChanges ?? 0), publishedBy: input.actor, publishedAt: input.at
    };
    const list = this.store.versions.get(restaurantId) ?? [];
    // the snapshot holds the menu as it is after this publish: the released drafts are part of it
    const released = dishes.map((d) => (d.status === 'draft' ? { ...d, status: 'published' as const } : d));
    const picks = this.store.picks.filter((x) => x.restaurantId === restaurantId).map((x) => x.wineId);
    list.push({ info, snapshot: copy(buildSnapshot({ restaurant, dishes: released, wines: this.store.wines.get(restaurantId) ?? [], pairings, picks })) });
    this.store.versions.set(restaurantId, list);
    pairings.forEach((p) => { p.dirty = false; });
    drafts.forEach((d) => { d.status = 'published'; });
    restaurant.publishedAt = input.at;
    return { ...info };
  }
}

export class MemoryContentWriteRepository implements ContentWriteRepository {
  constructor(private readonly store: MemoryStore) {}

  async setDishTranslations(restaurantId: string, dishId: string, next: DishTranslations, expected?: DishTranslations) {
    const d = (this.store.dishes.get(restaurantId) ?? []).find((x) => x.id === dishId);
    if (!d) throw new NotFoundError('Dish');
    if (expected !== undefined && !sameTranslations(d.translations, expected)) throw new VersionConflictError();
    d.translations = copy(next);
  }

  async setWineTranslations(restaurantId: string, wineId: string, next: WineTranslations, expected?: WineTranslations) {
    const w = (this.store.wines.get(restaurantId) ?? []).find((x) => x.id === wineId);
    if (!w) throw new NotFoundError('Wine');
    if (expected !== undefined && !sameTranslations(w.translations, expected)) throw new VersionConflictError();
    w.translations = copy(next);
  }

  async setRestaurantContent(restaurantId: string, next: RestaurantContent, expected?: RestaurantContent) {
    const r = this.store.restaurants.find((x) => x.id === restaurantId);
    if (!r) throw new NotFoundError('Restaurant');
    if (expected !== undefined && !sameTranslations({ contentLocale: r.contentLocale, translations: r.translations }, expected)) throw new VersionConflictError();
    r.contentLocale = next.contentLocale;
    r.translations = copy(next.translations);
  }
}

export class MemoryProfileWriteRepository implements ProfileWriteRepository {
  constructor(private readonly store: MemoryStore) {}

  async setDishProfile(restaurantId: string, dishId: string, next: DishProfile, edit: ProfileEditRecord, expected?: DishProfile) {
    const d = (this.store.dishes.get(restaurantId) ?? []).find((x) => x.id === dishId);
    if (!d) throw new NotFoundError('Dish');
    if (expected !== undefined && profileVersion(d.profile) !== profileVersion(expected)) throw new VersionConflictError();
    d.profile = copy(next);
    this.store.profileEdits.push({ ...copy(edit), restaurantId });
  }

  async setWineProfile(restaurantId: string, wineId: string, next: WineProfile, edit: ProfileEditRecord, expected?: WineProfile) {
    const w = (this.store.wines.get(restaurantId) ?? []).find((x) => x.id === wineId);
    if (!w) throw new NotFoundError('Wine');
    if (expected !== undefined && profileVersion(w.profile) !== profileVersion(expected)) throw new VersionConflictError();
    w.profile = copy(next);
    this.store.profileEdits.push({ ...copy(edit), restaurantId });
  }

  async listProfileEdits(restaurantId: string, filter: { kind?: 'dish' | 'wine'; subjectId?: string } = {}) {
    return this.store.profileEdits
      .filter((e) => e.restaurantId === restaurantId && (!filter.kind || e.kind === filter.kind) && (!filter.subjectId || e.subjectId === filter.subjectId))
      .map(({ restaurantId: _r, ...e }) => copy(e))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  }
}

/** Writes of dish and wine fields (spec 2026-11-16-catalog-field-editing): the same checks, in the same order, as the PostgreSQL repository. */
export class MemoryCatalogWriteRepository implements CatalogWriteRepository {
  constructor(private readonly store: MemoryStore) {}

  async updateDish(restaurantId: string, dishId: string, next: DishFields, expectedVersion: string | undefined, edit: CatalogEditRecord) {
    const list = this.store.dishes.get(restaurantId) ?? [];
    const d = list.find((x) => x.id === dishId);
    if (!d) throw new NotFoundError('Dish');
    const current = dishFieldsOf(d);
    checkFieldsVersion(dishFieldsVersion(current), expectedVersion);
    assertDishUnique(current, next, d.id, list);
    Object.assign(d, copy(next));
    this.store.catalogEdits.push({ ...copy(edit), restaurantId });
  }

  async updateWine(restaurantId: string, wineId: string, next: WineFields, expectedVersion: string | undefined, edit: CatalogEditRecord) {
    const list = this.store.wines.get(restaurantId) ?? [];
    const w = list.find((x) => x.id === wineId);
    if (!w) throw new NotFoundError('Wine');
    const current = wineFieldsOf(w);
    checkFieldsVersion(wineFieldsVersion(current), expectedVersion);
    assertWineUnique(current, next, w.id, list);
    const { listNumber, ...rest } = copy(next);
    Object.assign(w, rest);
    if (listNumber === null) delete w.listNumber;
    else w.listNumber = listNumber;
    this.store.catalogEdits.push({ ...copy(edit), restaurantId });
  }

  private addSuggestions(restaurantId: string, suggestions: readonly Pairing[]) {
    const list = this.store.pairings.get(restaurantId) ?? [];
    this.store.pairings.set(restaurantId, list);
    const taken = new Set(list.map((p) => `${p.dishId}:${p.wineId}`));
    let added = 0;
    for (const p of suggestions) {
      const key = `${p.dishId}:${p.wineId}`;
      if (taken.has(key)) continue;
      taken.add(key);
      list.push({ ...copy(p), status: 'suggested', role: null, rank: null, dirty: false, version: 1 });
      added++;
    }
    return added;
  }

  async createDish(restaurantId: string, dish: Dish, suggestions: readonly Pairing[], edit: CatalogEditRecord) {
    const list = this.store.dishes.get(restaurantId);
    if (!list) throw new NotFoundError('Restaurant');
    const fields = dishFieldsOf(dish);
    assertDishUnique({ ...fields, name: '' }, fields, dish.id, list);
    list.push(copy(dish));
    this.addSuggestions(restaurantId, suggestions);
    this.store.catalogEdits.push({ ...copy(edit), restaurantId });
  }

  async createWine(restaurantId: string, wine: Wine, opts: { autoListNumber: boolean }, suggestions: readonly Pairing[], edit: CatalogEditRecord) {
    const list = this.store.wines.get(restaurantId);
    if (!list) throw new NotFoundError('Restaurant');
    const made = copy(wine);
    if (opts.autoListNumber) made.listNumber = nextListNumber(list);
    const fields = wineFieldsOf(made);
    assertWineUnique({ ...fields, producer: '', name: '', vintage: 'NV', listNumber: null }, fields, made.id, list);
    list.push(made);
    this.addSuggestions(restaurantId, suggestions);
    this.store.catalogEdits.push({ ...copy(edit), restaurantId, after: { ...copy(edit.after), listNumber: made.listNumber ?? null } });
    return { listNumber: made.listNumber ?? null };
  }

  async setDishStatus(restaurantId: string, dishId: string, change: { from: 'published' | 'hidden'; to: 'published' | 'hidden' }, expectedVersion: string | undefined, edit: CatalogEditRecord, suggestions: readonly Pairing[]) {
    const d = (this.store.dishes.get(restaurantId) ?? []).find((x) => x.id === dishId);
    if (!d) throw new NotFoundError('Dish');
    checkFieldsVersion(dishVisibilityVersion(d), expectedVersion);
    if (d.status !== change.from) throw new VersionConflictError();
    d.status = change.to;
    const list = this.store.pairings.get(restaurantId) ?? [];
    const taken = new Set(list.map((p) => `${p.dishId}:${p.wineId}`));
    let added = 0;
    for (const p of suggestions) {
      const key = `${p.dishId}:${p.wineId}`;
      if (taken.has(key)) continue;
      taken.add(key);
      list.push({ ...copy(p), status: 'suggested', role: null, rank: null, dirty: false, version: 1 });
      added++;
    }
    this.store.catalogEdits.push({ ...copy(edit), restaurantId });
    return added;
  }
}

export class MemoryCatalogEditRepository implements CatalogEditRepository {
  constructor(private readonly store: MemoryStore) {}

  async list(restaurantId: string, filter: { kind?: 'dish' | 'wine'; subjectId?: string; identityOnly?: boolean } = {}) {
    return this.store.catalogEdits
      .filter((e) => e.restaurantId === restaurantId && (!filter.kind || e.kind === filter.kind) && (!filter.subjectId || e.subjectId === filter.subjectId) && (!filter.identityOnly || e.identity))
      .map(({ restaurantId: _r, ...e }) => copy(e))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  }

  async latest(restaurantId: string, kind: 'dish' | 'wine', subjectId: string) {
    return (await this.list(restaurantId, { kind, subjectId }))[0] ?? null;
  }
}

export class MemoryPicksRepository implements PicksRepository {
  constructor(private readonly store: MemoryStore) {}

  private mine(restaurantId: string) {
    return this.store.picks.filter((x) => x.restaurantId === restaurantId);
  }

  async list(restaurantId: string): Promise<PickRecord[]> {
    const wines = new Map((this.store.wines.get(restaurantId) ?? []).map((w) => [w.id, w]));
    return this.mine(restaurantId)
      .filter((x) => wines.has(x.wineId))
      .map(({ restaurantId: _r, ...x }) => ({ ...x, active: wines.get(x.wineId)!.active }))
      .sort((a, b) => (a.wineId < b.wineId ? -1 : a.wineId > b.wineId ? 1 : 0));
  }

  async set(restaurantId: string, input: SetPickInput) {
    const wine = (this.store.wines.get(restaurantId) ?? []).find((w) => w.id === input.wineId);
    if (!wine) throw new NotFoundError('Wine');
    const before = (await this.list(restaurantId)).map((x) => x.wineId);
    if (input.expectedVersion !== undefined && input.expectedVersion !== picksVersion(before)) throw new VersionConflictError();
    const present = before.includes(input.wineId);
    if (input.enabled === present) return { changed: false };
    if (input.enabled) {
      if (!wine.active) throw new ValidationError('wine_inactive', 'Only an active wine can be marked as a pick.');
      if (before.length >= input.max) throw new ValidationError('too_many_picks', `A restaurant can mark at most ${input.max} wines.`);
      this.store.picks.push({ restaurantId, wineId: input.wineId, active: true, setAt: input.at, setBy: input.actor, setById: input.actorId });
    } else {
      const i = this.store.picks.findIndex((x) => x.restaurantId === restaurantId && x.wineId === input.wineId);
      this.store.picks.splice(i, 1);
    }
    const after = (await this.list(restaurantId)).map((x) => x.wineId);
    this.store.pickEdits.push({ restaurantId, id: input.editId, wineId: input.wineId, enabled: input.enabled, actor: input.actor, actorId: input.actorId, before, after, at: input.at });
    return { changed: true };
  }

  async listEdits(restaurantId: string): Promise<PickEditRecord[]> {
    return this.store.pickEdits
      .filter((e) => e.restaurantId === restaurantId)
      .map(({ restaurantId: _r, ...e }) => copy(e))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  }
}

export class MemoryAuthRepository implements AuthRepository {
  constructor(private readonly store: MemoryStore) {}

  async findUserByEmail(email: string) {
    const u = this.store.users.find((x) => x.email === email);
    return u ? copy(u) : null;
  }

  async membershipsOf(userId: string): Promise<Membership[]> {
    // only active memberships grant access: a deactivated person loses it on the next request (spec E12 R2)
    // the restaurant's status is read now, never copied into the row: a pause takes effect on the next request (spec E14 R6); a
    // membership of a restaurant that is not in the store serves nothing (fails closed, like a missing join in PostgreSQL)
    return this.store.memberships.filter((m) => m.userId === userId && m.status === 'active')
      .map((m) => ({
        restaurantId: m.restaurantId, restaurantSlug: m.restaurantSlug, restaurantName: m.restaurantName, role: m.role,
        restaurantStatus: this.store.restaurants.find((r) => r.id === m.restaurantId)?.status ?? 'archived'
      }));
  }

  async registerFailedLogin(userId: string, input: { maxAttempts: number; lockMs: number; now: string }) {
    const u = this.store.users.find((x) => x.id === userId);
    if (!u) return { attempts: 0, lockedUntil: null };
    const expired = !!u.lockedUntil && Date.parse(u.lockedUntil) <= Date.parse(input.now);
    const attempts = (expired ? 0 : u.failedAttempts) + 1;
    u.failedAttempts = attempts;
    u.lockedUntil = attempts >= input.maxAttempts ? new Date(Date.parse(input.now) + input.lockMs).toISOString() : expired ? null : u.lockedUntil;
    return { attempts, lockedUntil: u.lockedUntil };
  }

  async registerSuccessfulLogin(userId: string, at: string) {
    const u = this.store.users.find((x) => x.id === userId);
    if (u) { u.failedAttempts = 0; u.lockedUntil = null; u.lastLoginAt = at; }
  }

  async createSession(session: SessionRecord) {
    this.store.sessions.push(copy(session));
  }

  async findSession(tokenHash: string) {
    const session = this.store.sessions.find((s) => s.tokenHash === tokenHash);
    const user = session && this.store.users.find((u) => u.id === session.userId);
    return session && user ? { session: copy(session), user: copy(user) } : null;
  }

  async deleteSession(tokenHash: string) {
    const i = this.store.sessions.findIndex((s) => s.tokenHash === tokenHash);
    if (i >= 0) this.store.sessions.splice(i, 1);
  }

  async updatePasswordHash(userId: string, passwordHash: string) {
    const u = this.store.users.find((x) => x.id === userId);
    if (u) u.passwordHash = passwordHash;
  }

  async deleteExpiredSessions(now: string) {
    const before = this.store.sessions.length;
    const keep = this.store.sessions.filter((s) => Date.parse(s.expiresAt) > Date.parse(now));
    this.store.sessions.splice(0, before, ...keep);
    return before - keep.length;
  }
}

export class MemoryTeamRepository implements TeamRepository {
  constructor(private readonly store: MemoryStore) {}

  private member(m: StoredMembership): TeamMember {
    const u = this.store.users.find((x) => x.id === m.userId)!;
    return {
      membershipId: m.membershipId, userId: m.userId, name: u.name, email: u.email, role: m.role, status: m.status, version: m.version,
      lastLoginAt: u.lastLoginAt, createdAt: m.createdAt, deactivatedAt: m.deactivatedAt, deactivatedBy: m.deactivatedBy
    };
  }

  async list(restaurantId: string) {
    return this.store.memberships.filter((m) => m.restaurantId === restaurantId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.membershipId.localeCompare(b.membershipId))
      .map((m) => this.member(m));
  }

  async find(restaurantId: string, membershipId: string) {
    const m = this.store.memberships.find((x) => x.restaurantId === restaurantId && x.membershipId === membershipId);
    return m ? this.member(m) : null;
  }

  async findByUser(restaurantId: string, userId: string) {
    const m = this.store.memberships.find((x) => x.restaurantId === restaurantId && x.userId === userId);
    return m ? this.member(m) : null;
  }

  /** One synchronous block, so it is atomic like the database transaction: every check runs before the first write. */
  async applyChange(restaurantId: string, membershipId: string, change: TeamChange) {
    const m = this.store.memberships.find((x) => x.restaurantId === restaurantId && x.membershipId === membershipId);
    if (!m) throw new NotFoundError('Team member');
    const role = change.set.role ?? m.role;
    const status = change.set.status ?? m.status;
    const others = this.store.memberships.filter((x) => x.restaurantId === restaurantId && x.membershipId !== membershipId && x.role === 'owner' && x.status === 'active').length;
    // first: a request decided on stale rows must never take the last owner away, whoever the actor is now (AC23)
    assertKeepsAnOwner(m, { role, status }, others);
    // the actor, from the rows as they are now: the service decided on rows it read earlier
    const actor = this.store.memberships.find((x) => x.restaurantId === restaurantId && x.userId === change.actorUserId);
    if (!actor) throw new ForbiddenError();
    assertChangeAllowed(actor, this.member(m), change.set);
    if (m.version !== change.expectedVersion) throw new VersionConflictError();
    assertChangeEvents(restaurantId, change.actorUserId, m.userId, change.events);
    if (change.events.some((e) => this.store.authEvents.some((x) => x.id === e.id))) throw new InvariantError('duplicate_event', 'The audit event already exists.');
    if (status !== m.status) {
      m.deactivatedAt = status === 'deactivated' ? change.at : null;
      m.deactivatedBy = status === 'deactivated' ? change.actorUserId : null;
    }
    m.role = role;
    m.status = status;
    m.version += 1;
    for (const e of change.events) this.store.authEvents.push(copy(e));
    return this.member(m);
  }
}

export class MemoryAuthAuditRepository implements AuthAuditRepository {
  constructor(private readonly store: MemoryStore) {}

  async record(restaurantId: string | null, event: AuthEvent) {
    assertValidAuthEvent(restaurantId, event);
    if (this.store.authEvents.some((e) => e.id === event.id)) throw new InvariantError('duplicate_event', 'The audit event already exists.');
    this.store.authEvents.push(copy(event));
  }

  async list(restaurantId: string, filter: AuthEventFilter = {}) {
    const { before } = filter;
    // the listing order is (at, id) descending; a page continues strictly after the cursor in that order
    const rows = this.store.authEvents
      .filter((e) => e.restaurantId === restaurantId && (!filter.type || e.type === filter.type) && (!filter.subjectUserId || e.subjectUserId === filter.subjectUserId)
        && (!before || e.at < before.at || (e.at === before.at && e.id < before.id)))
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
    return copy(rows.slice(0, authEventLimit(filter.limit)));
  }
}

/**
 * Invitations in memory. Every method is one synchronous block (after its first `await`-free check), so each is atomic like the
 * database transaction: the checks run before the first write, and a failed check writes nothing.
 */
export class MemoryInvitationRepository implements InvitationRepository {
  constructor(private readonly store: MemoryStore) {}

  private memberOf(restaurantId: string, userId: string) {
    return this.store.memberships.find((m) => m.restaurantId === restaurantId && m.userId === userId) ?? null;
  }

  private view(i: StoredInvitation): Invitation {
    const creator = this.store.users.find((u) => u.id === i.createdBy);
    return { id: i.id, restaurantId: i.restaurantId, email: i.email, role: i.role, createdBy: i.createdBy, createdByName: creator?.name ?? null, createdAt: i.createdAt, expiresAt: i.expiresAt };
  }

  private pending(restaurantId: string) {
    return this.store.invitations.filter((i) => i.restaurantId === restaurantId && i.usedAt === null && i.revokedAt === null);
  }

  async listPending(restaurantId: string) {
    return this.pending(restaurantId).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).map((i) => this.view(i));
  }

  async create(restaurantId: string, input: CreateInvitation) {
    const { invitation: n, platform, event } = input;
    if (!this.store.restaurants.some((r) => r.id === restaurantId)) throw new NotFoundError('Restaurant');
    const actor = this.memberOf(restaurantId, n.createdBy);
    if (platform) assertPlatformMayInvite(actor, this.store.memberships.filter((m) => m.restaurantId === restaurantId && m.role === 'owner' && m.status === 'active').length, n.role);
    else {
      if (!actor) throw new ForbiddenError();
      assertMayInvite(actor, n.role);
    }
    // both sides in lower case: an account stored in mixed case before the address was normalised is still the same person
    if (this.store.users.some((u) => u.email.toLowerCase() === n.email && this.memberOf(restaurantId, u.id))) throw new AlreadyMemberError();
    // the invitations this one replaces: the inviter must have been entitled to hand out each of them
    const replaced = this.pending(restaurantId).filter((i) => i.email === n.email);
    // an expired invitation is no obstacle: it is replaced whatever its role (only a live one the inviter could not have made refuses them)
    if (!platform) for (const r of replaced) if (Date.parse(r.expiresAt) > Date.parse(n.createdAt)) assertMayInvite(actor!, r.role);
    assertInvitationEvent(restaurantId, event, 'invite_created', n.createdBy, n.id);
    if (this.store.authEvents.some((e) => e.id === event.id) || this.store.invitations.some((i) => i.id === n.id || i.tokenHash === n.tokenHash)) throw new InvariantError('duplicate_event', 'The invitation or its event already exists.');
    for (const r of replaced) r.revokedAt = n.createdAt;
    const row: StoredInvitation = { id: n.id, restaurantId, email: n.email, role: n.role, tokenHash: n.tokenHash, platform, createdBy: n.createdBy, createdAt: n.createdAt, expiresAt: n.expiresAt, usedAt: null, revokedAt: null };
    this.store.invitations.push(row);
    this.store.authEvents.push(copy(event));
    return this.view(row);
  }

  async revoke(restaurantId: string, invitationId: string, input: RevokeInvitation) {
    const row = this.pending(restaurantId).find((i) => i.id === invitationId);
    if (!row) throw new NotFoundError('Invitation');
    const actor = this.memberOf(restaurantId, input.actorUserId);
    if (!actor) throw new ForbiddenError();
    assertMayInvite(actor, row.role);
    assertInvitationEvent(restaurantId, input.event, 'invite_revoked', input.actorUserId, row.id);
    if (this.store.authEvents.some((e) => e.id === input.event.id)) throw new InvariantError('duplicate_event', 'The audit event already exists.');
    row.revokedAt = input.at;
    this.store.authEvents.push(copy(input.event));
  }

  private usable(tokenHash: string, now: string): StoredInvitation | null {
    const row = this.store.invitations.find((i) => i.tokenHash === tokenHash);
    if (!row || row.usedAt !== null || row.revokedAt !== null || Date.parse(row.expiresAt) <= Date.parse(now)) return null;
    const owners = this.store.memberships.filter((m) => m.restaurantId === row.restaurantId && m.role === 'owner' && m.status === 'active').length;
    return invitationStillValid(row, this.memberOf(row.restaurantId, row.createdBy), owners) ? row : null;
  }

  async findUsable(tokenHash: string, now: string): Promise<InvitationPreview | null> {
    const row = this.usable(tokenHash, now);
    const restaurant = row && this.store.restaurants.find((r) => r.id === row.restaurantId);
    return row && restaurant ? { id: row.id, restaurantId: row.restaurantId, restaurantSlug: restaurant.slug, restaurantName: restaurant.name, email: row.email, role: row.role, expiresAt: row.expiresAt } : null;
  }

  async accept(input: AcceptInvitation): Promise<AcceptedInvitation> {
    const row = this.usable(input.tokenHash, input.now);
    const restaurant = row && this.store.restaurants.find((r) => r.id === row.restaurantId);
    if (!row || !restaurant) throw new InvalidTokenError();
    if ((input.newAccount === null) === (input.existingUserId === null)) throw new InvariantError('invalid_accept', 'Give either a new account or an existing user.');
    let userId: string;
    if (input.newAccount) {
      if (this.store.users.some((u) => u.email.toLowerCase() === row.email)) throw new ValidationError('account_exists', 'An account with this e-mail address already exists. Sign in to it first.');
      userId = input.newAccount.userId;
    } else {
      const user = this.store.users.find((u) => u.id === input.existingUserId);
      if (!user || user.email.toLowerCase() !== row.email) throw new ValidationError('wrong_account', 'This invitation is for another account. Sign out and open the link again.');
      userId = user.id;
    }
    if (this.memberOf(row.restaurantId, userId)) throw new AlreadyMemberError();
    if (this.store.authEvents.some((e) => e.id === input.eventId) || this.store.memberships.some((m) => m.membershipId === input.membershipId)) throw new InvariantError('duplicate_event', 'The membership or its event already exists.');
    if (input.newAccount) {
      this.store.users.push({ id: userId, email: row.email, name: input.newAccount.name, passwordHash: input.newAccount.passwordHash, failedAttempts: 0, lockedUntil: null, lastLoginAt: null, isStaff: false });
    }
    row.usedAt = input.now;
    this.store.memberships.push({
      userId, membershipId: input.membershipId, restaurantId: row.restaurantId, restaurantSlug: restaurant.slug, restaurantName: restaurant.name, role: row.role,
      status: 'active', version: 1, createdAt: input.now, deactivatedAt: null, deactivatedBy: null
    });
    const event: AuthEvent = { id: input.eventId, restaurantId: row.restaurantId, actorUserId: userId, subjectUserId: userId, type: 'invite_accepted', meta: { role: row.role, invitation_id: row.id, membership_id: input.membershipId }, at: input.now };
    assertValidAuthEvent(row.restaurantId, event);
    this.store.authEvents.push(event);
    return { restaurantId: row.restaurantId, restaurantSlug: restaurant.slug, userId, email: row.email, role: row.role };
  }
}

export class MemoryImportRepository implements ImportRepository {
  constructor(private readonly store: MemoryStore) {}

  private job(restaurantId: string, id: string) {
    return this.store.importJobs.find((j) => j.restaurantId === restaurantId && j.id === id);
  }

  async create(job: ImportJob) {
    this.store.importJobs.push(copy(job));
  }

  async find(restaurantId: string, jobId: string) {
    const j = this.job(restaurantId, jobId);
    return j ? copy(j) : null;
  }

  async listRecent(restaurantId: string, limit: number) {
    return copy(this.store.importJobs.filter((j) => j.restaurantId === restaurantId).reverse().slice(0, limit));
  }

  async saveRows(restaurantId: string, jobId: string, rows: ImportJob['rows']) {
    const j = this.job(restaurantId, jobId);
    if (!j || j.status !== 'preview_ready') return false;
    j.rows = copy(rows);
    return true;
  }

  async cancel(restaurantId: string, jobId: string) {
    const j = this.job(restaurantId, jobId);
    if (!j || j.status !== 'preview_ready') return false;
    j.status = 'cancelled';
    return true;
  }

  async confirm(restaurantId: string, jobId: string, plan: ImportPlan, at: string) {
    const j = this.job(restaurantId, jobId);
    if (!j) throw new NotFoundError('Import');
    if (j.status !== 'preview_ready') throw new InvariantError('job_closed', 'This import is already finished.');
    if (plan.kind === 'sales') return this.confirmSales(restaurantId, j, plan, at);
    this.confirmCatalog(restaurantId, plan);
    Object.assign(j, { status: 'confirmed', confirmedAt: at, result: copy(plan.result) });
    return { replacedChecks: 0 };
  }

  /** Q4: the active lines of the same checks are marked replaced by this job, then the new lines are added. */
  private confirmSales(restaurantId: string, j: ImportJob, plan: SalesImportPlan, at: string) {
    const keys = new Set(plan.checks.map((k: CheckKey) => `${k.businessDate}|${k.checkId}`));
    const replaced = new Set<string>();
    for (const l of this.store.salesLines) {
      const key = `${l.businessDate}|${l.checkId}`;
      if (l.restaurantId !== restaurantId || l.replacedAt !== null || !keys.has(key)) continue;
      l.replacedAt = at;
      l.replacedByJobId = j.id;
      replaced.add(key);
    }
    this.store.salesLines.push(...plan.records.map((r) => ({ ...copy(r), restaurantId, importJobId: j.id, replacedAt: null, replacedByJobId: null })));
    Object.assign(j, { status: 'confirmed', confirmedAt: at, result: { ...copy(plan.result), replaced: replaced.size } });
    return { replacedChecks: replaced.size };
  }

  private confirmCatalog(restaurantId: string, plan: CatalogImportPlan) {
    // all or nothing: work on copies, replace the store's lists only when everything applied
    const dishes = copy(this.store.dishes.get(restaurantId) ?? []);
    const wines = copy(this.store.wines.get(restaurantId) ?? []);
    const pairings = copy(this.store.pairings.get(restaurantId) ?? []);
    for (const u of plan.dishUpdates) {
      const d = dishes.find((x) => x.id === u.id);
      if (!d) throw new NotFoundError('Dish');
      Object.assign(d, { description: u.description, category: u.category, price: u.price });
      if (u.translations) d.translations = copy(u.translations);
    }
    for (const u of plan.wineUpdates) {
      const w = wines.find((x) => x.id === u.id);
      if (!w) throw new NotFoundError('Wine');
      Object.assign(w, { glassPrice: u.glassPrice, bottlePrice: u.bottlePrice });
      if (u.translations) w.translations = copy(u.translations);
    }
    dishes.push(...copy(plan.newDishes));
    wines.push(...copy(plan.newWines));
    pairings.push(...copy(plan.newPairings).map((p) => ({ ...p, dirty: false, version: 1 })));
    assertInvariants(pairings);
    this.store.dishes.set(restaurantId, dishes);
    this.store.wines.set(restaurantId, wines);
    this.store.pairings.set(restaurantId, pairings);
  }
}

/** Sales lines in memory (spec 2026-10-15-pos-sales-import-attach-rate): the same sums as the SQL `GROUP BY`. */
export class MemorySalesRepository implements SalesRepository {
  constructor(private readonly store: MemoryStore) {}

  private active(restaurantId: string) {
    return this.store.salesLines.filter((l) => l.restaurantId === restaurantId && l.replacedAt === null);
  }

  async checkTotals(restaurantId: string, period: SalesPeriod) {
    const lines = this.active(restaurantId).filter((l) => l.businessDate >= period.from && l.businessDate <= period.to);
    // byte order, as PostgreSQL's `collate "C"`
    const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
    return aggregateChecks(lines).sort((a, b) => cmp(a.businessDate, b.businessDate) || cmp(a.checkId, b.checkId));
  }

  async checkTotalsMarked(restaurantId: string, period: SalesPeriod): Promise<MarkedCheckTotals[]> {
    const coded = new Set(this.active(restaurantId)
      .filter((l) => l.recommendationCode && l.quantity > 0 && l.businessDate >= period.from && l.businessDate <= period.to)
      .map((l) => `${l.businessDate}|${l.checkId}`));
    return (await this.checkTotals(restaurantId, period)).map((c) => ({ ...c, hasCode: coded.has(`${c.businessDate}|${c.checkId}`) }));
  }

  async dataRange(restaurantId: string): Promise<SalesPeriod | null> {
    const days = this.active(restaurantId).map((l) => l.businessDate).sort();
    return days.length ? { from: days[0], to: days[days.length - 1] } : null;
  }

  async countChecks(restaurantId: string, keys: CheckKey[]) {
    const wanted = new Set(keys.map((k) => `${k.businessDate}|${k.checkId}`));
    return new Set(this.active(restaurantId).map((l) => `${l.businessDate}|${l.checkId}`).filter((k) => wanted.has(k))).size;
  }
}

export class MemoryProofLaunchRepository implements ProofLaunchRepository {
  constructor(private readonly store: MemoryStore) {}

  private mine(restaurantId: string): ProofLaunchEntry[] {
    return this.store.proofLaunch.filter((e) => e.restaurantId === restaurantId).map(({ restaurantId: _r, ...e }) => ({ ...e })).sort((a, b) => b.seq - a.seq);
  }

  async current(restaurantId: string) {
    return this.mine(restaurantId)[0] ?? null;
  }

  async history(restaurantId: string) {
    return this.mine(restaurantId);
  }

  // one synchronous step between the check and the push, so parallel callers cannot both pass the check
  async append(restaurantId: string, input: AppendLaunchDayInput): Promise<ProofLaunchEntry> {
    if (!this.store.restaurants.some((r) => r.id === restaurantId)) throw new NotFoundError('Restaurant');
    const rows = this.mine(restaurantId);
    const reason = checkLaunchAppend(rows[0] ?? null, input);
    const entry: ProofLaunchEntry = {
      id: input.id, seq: (rows[0]?.seq ?? 0) + 1, launchDay: input.launchDay, reason, setByRole: input.setByRole, setByMembershipId: input.setByMembershipId, setAt: input.at
    };
    this.store.proofLaunch.push({ ...entry, restaurantId });
    return { ...entry };
  }
}

export class MemoryOpportunityDismissalRepository implements OpportunityDismissalRepository {
  constructor(private readonly store: MemoryStore) {}

  async listActive(restaurantId: string, now: Date) {
    const at = now.getTime();
    return [...(this.store.dismissals.get(restaurantId)?.values() ?? [])]
      .filter((d) => Date.parse(d.expiresAt) > at)
      .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt) || a.key.localeCompare(b.key))
      .map(copy);
  }

  async upsert(restaurantId: string, dismissal: OpportunityDismissal) {
    let rows = this.store.dismissals.get(restaurantId);
    if (!rows) this.store.dismissals.set(restaurantId, (rows = new Map()));
    const existing = rows.get(dismissal.key);
    rows.set(dismissal.key, existing
      ? { ...existing, dismissedBy: dismissal.dismissedBy, dismissedById: dismissal.dismissedById, dismissedAt: dismissal.dismissedAt, expiresAt: dismissal.expiresAt }
      : copy(dismissal));
  }

  async remove(restaurantId: string, key: string) {
    return this.store.dismissals.get(restaurantId)?.delete(key) ?? false;
  }
}

/** The in-memory data source keeps this many usage events at most (R7): a demo server must not grow without bound. */
export const MAX_MEMORY_GUEST_EVENTS = 10_000;

export class MemoryGuestInteractionRepository implements GuestInteractionRepository {
  constructor(private readonly store: MemoryStore) {}

  async record(restaurantId: string, events: GuestInteractionInput[]) {
    const list = this.store.guestInteractions;
    for (const e of events) list.push({ ...copy(e), restaurantId });
    if (list.length > MAX_MEMORY_GUEST_EVENTS) list.splice(0, list.length - MAX_MEMORY_GUEST_EVENTS);
  }

  async listBySession(restaurantId: string, sessionId: string): Promise<GuestInteraction[]> {
    return this.store.guestInteractions
      .filter((e) => e.restaurantId === restaurantId && e.sessionId === sessionId)
      .map((e) => ({
        sessionId: e.sessionId, name: e.name, dishId: e.dishId ?? null, wineId: e.wineId ?? null,
        props: copy(e.props), engineVersion: e.engineVersion, createdAt: e.createdAt.toISOString()
      }));
  }

  async countGuestSessions(restaurantId: string, range: { from: Date; to: Date }) {
    const from = range.from.getTime();
    const to = range.to.getTime();
    const sessions = new Set<string>();
    for (const e of this.store.guestInteractions) {
      const at = e.createdAt.getTime();
      if (e.restaurantId === restaurantId && e.name === 'guest_session_started' && at >= from && at < to) sessions.add(e.sessionId);
    }
    return sessions.size;
  }

  async usageTotals(restaurantId: string, range: { from: Date; to: Date }): Promise<UsageTotals> {
    const from = range.from.getTime();
    const to = range.to.getTime();
    const inWindow = this.store.guestInteractions.filter((e) => {
      const at = e.createdAt.getTime();
      return e.restaurantId === restaurantId && at >= from && at < to;
    });
    const guest = new Set(inWindow.filter((e) => e.name === 'guest_session_started').map((e) => e.sessionId));
    const views = new Set<string>();
    const withViews = new Set<string>();
    const withDishSelection = new Set<string>();
    const lookups = new Set<string>();
    for (const e of inWindow) {
      if (e.name === 'staff_lookup' || e.name === 'staff_table_lookup') {
        lookups.add(JSON.stringify([e.sessionId, e.name, e.dishId ?? null, e.dishId ? null : e.props.dishIds ?? null]));
      }
      if (!guest.has(e.sessionId)) continue;
      if (e.name === 'recommendations_viewed' && e.dishId) {
        views.add(`${e.sessionId}|${e.dishId}`);
        withViews.add(e.sessionId);
      }
      if (e.name === 'wine_selected' && e.props.context === 'dish') withDishSelection.add(e.sessionId);
    }
    return {
      sessions: guest.size,
      recommendationViews: views.size,
      sessionsWithViews: withViews.size,
      sessionsWithSelection: [...withViews].filter((s) => withDishSelection.has(s)).length,
      staffLookups: lookups.size
    };
  }

  async pairingStats(restaurantId: string, range: { from: Date; to: Date }): Promise<PairingStat[]> {
    const from = range.from.getTime();
    const to = range.to.getTime();
    const inWindow = this.store.guestInteractions.filter((e) => {
      const at = e.createdAt.getTime();
      return e.restaurantId === restaurantId && at >= from && at < to;
    });
    const guest = new Set(inWindow.filter((e) => e.name === 'guest_session_started').map((e) => e.sessionId));
    const key = (...parts: string[]) => JSON.stringify(parts);
    // (session, dish, wine) → source of the latest view; events are in write order, so a later one wins a tie
    const latest = new Map<string, { at: number; source: PairingStatSource; sessionId: string; dishId: string; wineId: string }>();
    const selected = new Set<string>();
    for (const e of inWindow) {
      if (!guest.has(e.sessionId) || !e.dishId) continue;
      if (e.name === 'wine_selected' && e.wineId && e.props.context === 'dish') selected.add(key(e.sessionId, e.dishId, e.wineId));
      if (e.name !== 'recommendations_viewed' || !Array.isArray(e.props.items)) continue;
      const at = e.createdAt.getTime();
      for (const item of e.props.items as unknown[]) {
        const wineId = typeof item === 'object' && item !== null ? (item as { wineId?: unknown }).wineId : undefined;
        const source = statSource(typeof item === 'object' && item !== null ? (item as { tier?: unknown }).tier : undefined);
        if (typeof wineId !== 'string' || !source) continue;
        const k = key(e.sessionId, e.dishId, wineId);
        const prev = latest.get(k);
        if (!prev || at >= prev.at) latest.set(k, { at, source, sessionId: e.sessionId, dishId: e.dishId, wineId });
      }
    }
    const rows = new Map<string, PairingStat>();
    for (const [k, v] of latest) {
      const rowKey = key(v.dishId, v.wineId, v.source);
      const row = rows.get(rowKey) ?? { dishId: v.dishId, wineId: v.wineId, source: v.source, shown: 0, chosen: 0 };
      row.shown += 1;
      if (selected.has(k)) row.chosen += 1;
      rows.set(rowKey, row);
    }
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return [...rows.values()].sort((a, b) => cmp(a.dishId, b.dishId) || cmp(a.wineId, b.wineId) || cmp(a.source, b.source));
  }
}

/** The tier written by E02 (`usageTier`) as the source of a pairing stat; anything else is not counted. */
const statSource = (tier: unknown): PairingStatSource | null =>
  tier === 'sommelier_primary' || tier === 'sommelier' ? 'sommelier' : tier === 'engine' ? 'engine' : null;

/** The in-memory data source keeps this many recommendation codes at most (R11). */
export const MAX_MEMORY_RECOMMENDATION_CODES = 10_000;

const sameChoice = (a: RecommendationCodeRecord, b: Omit<RecommendationCodeRecord, 'confirmedAt'>) =>
  a.serviceDay === b.serviceDay && a.sessionId === b.sessionId && a.wineId === b.wineId && a.serving === b.serving &&
  a.dishIds.length === b.dishIds.length && a.dishIds.every((id, i) => id === b.dishIds[i]);

export class MemoryRecommendationCodeRepository implements RecommendationCodeRepository {
  constructor(private readonly store: MemoryStore) {}

  private rows(restaurantId: string) {
    return this.store.recommendationCodes.filter((r) => r.restaurantId === restaurantId);
  }

  private inPeriod(restaurantId: string, period: ServiceDayPeriod) {
    return this.rows(restaurantId).filter((r) => r.record.serviceDay >= period.from && r.record.serviceDay <= period.to);
  }

  async tryIssue(restaurantId: string, input: RecommendationCodeInput, sessionLimit?: number) {
    const rows = this.rows(restaurantId);
    if (sessionLimit !== undefined && rows.filter((r) => r.record.serviceDay === input.serviceDay && r.record.sessionId === input.sessionId).length >= sessionLimit) return { status: 'session_limit' as const };
    const existing = rows.find((r) => sameChoice(r.record, input));
    if (existing) return { status: 'existing' as const, record: copy(existing.record) };
    if (rows.some((r) => r.record.serviceDay === input.serviceDay && r.record.code === input.code)) return { status: 'code_taken' as const };
    const { id, ...fields } = copy(input);
    const record: RecommendationCodeRecord = { ...fields, confirmedAt: null };
    const list = this.store.recommendationCodes;
    list.push({ restaurantId, id, record, confirmedBy: null });
    if (list.length > MAX_MEMORY_RECOMMENDATION_CODES) list.splice(0, list.length - MAX_MEMORY_RECOMMENDATION_CODES);
    return { status: 'created' as const, record: copy(record) };
  }

  async findByCode(restaurantId: string, serviceDay: string, code: string) {
    const row = this.rows(restaurantId).find((r) => r.record.serviceDay === serviceDay && r.record.code === code);
    return row ? copy(row.record) : null;
  }

  async setConfirmed(restaurantId: string, serviceDay: string, code: string, at: Date | null, by: string | null) {
    const row = this.rows(restaurantId).find((r) => r.record.serviceDay === serviceDay && r.record.code === code);
    if (!row) return null;
    if (at === null) {
      row.record.confirmedAt = null;
      row.confirmedBy = null;
    } else if (row.record.confirmedAt === null) {
      row.record.confirmedAt = at.toISOString();
      row.confirmedBy = by;
    }
    return copy(row.record);
  }

  async countBySession(restaurantId: string, serviceDay: string, sessionId: string) {
    return this.rows(restaurantId).filter((r) => r.record.serviceDay === serviceDay && r.record.sessionId === sessionId).length;
  }

  async pairStats(restaurantId: string, period: ServiceDayPeriod): Promise<PairCodeStats[]> {
    const matched = this.posMatches(restaurantId);
    const stats = new Map<string, PairCodeStats>();
    for (const { record: r } of this.inPeriod(restaurantId, period)) {
      if (r.context === 'direct') continue;
      const pos = matched.has(`${r.serviceDay}|${r.code}`);
      const confirmed = r.confirmedAt !== null;
      for (const dishId of r.dishIds) {
        const key = `${dishId}|${r.wineId}|${r.context}`;
        const s = stats.get(key) ?? { dishId, wineId: r.wineId, context: r.context, issued: 0, staffConfirmed: 0, posMatched: 0, ordered: 0 };
        s.issued += 1;
        if (confirmed) s.staffConfirmed += 1;
        if (pos) s.posMatched += 1;
        if (confirmed || pos) s.ordered += 1;
        stats.set(key, s);
      }
    }
    return [...stats.values()].sort((a, b) => a.dishId.localeCompare(b.dishId) || a.wineId.localeCompare(b.wineId) || a.context.localeCompare(b.context));
  }

  async totals(restaurantId: string, period: ServiceDayPeriod) {
    const matched = this.posMatches(restaurantId);
    const rows = this.inPeriod(restaurantId, period);
    const isMatched = (r: RecommendationCodeRecord) => matched.has(`${r.serviceDay}|${r.code}`);
    const staffConfirmed = rows.filter((r) => r.record.confirmedAt !== null).length;
    const posMatched = rows.filter((r) => isMatched(r.record)).length;
    const ordered = rows.filter((r) => r.record.confirmedAt !== null || isMatched(r.record)).length;
    return { issued: rows.length, staffConfirmed, posMatched, ordered };
  }

  async unmatchedPosCodes(restaurantId: string, period: ServiceDayPeriod) {
    const issued = new Set(this.rows(restaurantId).map((r) => `${r.record.serviceDay}|${r.record.code}`));
    const unmatched = new Set<string>();
    for (const l of this.store.salesLines) {
      if (l.restaurantId !== restaurantId || l.replacedAt !== null || !l.recommendationCode) continue;
      if (l.businessDate < period.from || l.businessDate > period.to) continue;
      const key = `${l.businessDate}|${l.recommendationCode}`;
      if (!issued.has(key)) unmatched.add(key);
    }
    return unmatched.size;
  }

  /**
   * POS matches (R9): `${businessDate}|${code}` of every active check that has a code on one of its lines and wine sold
   * (glasses + bottles, summed over the check, above zero). The same rule as the SQL in `PgRecommendationCodeRepository`.
   */
  private posMatches(restaurantId: string): Set<string> {
    const lines = this.store.salesLines.filter((l) => l.restaurantId === restaurantId && l.replacedAt === null);
    const wineByCheck = new Map<string, number>();
    for (const l of lines) {
      if (l.itemType !== 'wine_glass' && l.itemType !== 'wine_bottle') continue;
      const check = `${l.businessDate}|${l.checkId}`;
      wineByCheck.set(check, (wineByCheck.get(check) ?? 0) + l.quantity);
    }
    const matched = new Set<string>();
    for (const l of lines) {
      if (l.recommendationCode && (wineByCheck.get(`${l.businessDate}|${l.checkId}`) ?? 0) > 0) matched.add(`${l.businessDate}|${l.recommendationCode}`);
    }
    return matched;
  }

  async countUnmatched(restaurantId: string, pairs: Array<{ businessDate: string; code: string }>) {
    const issued = new Set(this.rows(restaurantId).map((r) => `${r.record.serviceDay}|${r.record.code}`));
    return new Set(pairs.map((p) => `${p.businessDate}|${p.code}`).filter((k) => !issued.has(k))).size;
  }
}

export class MemoryAuditLogRepository implements AuditLogRepository {
  constructor(private readonly store: MemoryStore) {}

  async list(filter: AuditLogFilter = {}): Promise<AuditEntry[]> {
    return this.store.auditLog.filter((e) => auditMatches(e, filter)).sort(auditOrder).slice(0, auditLimit(filter.limit)).map(copy);
  }
}

export class MemoryPlatformWriteRepository implements PlatformWriteRepository {
  constructor(private readonly store: MemoryStore) {}

  /** The insert of the entry, as the table would refuse it: a repeated id breaks the primary key, and nothing of the change stays. */
  private assertInsertable(entry: AuditEntry): void {
    if (this.store.auditLog.some((e) => e.id === entry.id)) throw new InvariantError('duplicate_audit_entry', 'An audit entry with this id already exists.');
  }

  async setRestaurantStatus(restaurantId: string, change: RestaurantStatusChange, entry: AuditEntry) {
    assertRestaurantStatusEntry(restaurantId, entry);
    const r = this.store.restaurants.find((x) => x.id === restaurantId);
    if (!r) throw new NotFoundError('Restaurant');
    const version = this.store.statusVersions.get(restaurantId) ?? 1;
    if (version !== change.expectedVersion) throw new VersionConflictError();
    this.assertInsertable(entry);
    // every check passed: the change and its entry are applied together, as one transaction would
    r.status = change.status;
    this.store.statusVersions.set(restaurantId, version + 1);
    this.store.auditLog.push(copy(entry));
    return { status: r.status, statusVersion: version + 1 };
  }

  async restaurantStatus(restaurantId: string) {
    const r = this.store.restaurants.find((x) => x.id === restaurantId);
    return r ? { status: r.status, statusVersion: this.store.statusVersions.get(restaurantId) ?? 1 } : null;
  }

  async setStaff(userId: string, staff: boolean, entry: AuditEntry) {
    assertStaffEntry(userId, staff, entry);
    const u = this.store.users.find((x) => x.id === userId);
    if (!u) throw new NotFoundError('User');
    if (u.isStaff === staff) return { changed: false };
    if (!staff && this.store.users.filter((x) => x.isStaff).length <= 1) throw new InvariantError('last_staff', 'The platform must keep at least one staff account.');
    this.assertInsertable(entry);
    u.isStaff = staff;
    this.store.auditLog.push(copy(entry));
    return { changed: true };
  }
}

export function createMemoryRepositories(store: MemoryStore): Repositories {
  return {
    restaurantRepository: new MemoryRestaurantRepository(store),
    dishRepository: new MemoryDishRepository(store),
    wineRepository: new MemoryWineRepository(store),
    pairingRepository: new MemoryPairingRepository(store),
    pairingWriteRepository: new MemoryPairingWriteRepository(store),
    wineWriteRepository: new MemoryWineWriteRepository(store),
    restaurantWriteRepository: new MemoryRestaurantWriteRepository(store),
    publishRepository: new MemoryPublishRepository(store),
    contentWriteRepository: new MemoryContentWriteRepository(store),
    profileWriteRepository: new MemoryProfileWriteRepository(store),
    catalogWriteRepository: new MemoryCatalogWriteRepository(store),
    catalogEditRepository: new MemoryCatalogEditRepository(store),
    picksRepository: new MemoryPicksRepository(store),
    proofLaunchRepository: new MemoryProofLaunchRepository(store),
    importRepository: new MemoryImportRepository(store),
    opportunityDismissalRepository: new MemoryOpportunityDismissalRepository(store),
    guestInteractionRepository: new MemoryGuestInteractionRepository(store),
    recommendationCodeRepository: new MemoryRecommendationCodeRepository(store),
    salesRepository: new MemorySalesRepository(store),
    teamRepository: new MemoryTeamRepository(store),
    authAuditRepository: new MemoryAuthAuditRepository(store),
    invitationRepository: new MemoryInvitationRepository(store),
    auditLogRepository: new MemoryAuditLogRepository(store),
    platformWriteRepository: new MemoryPlatformWriteRepository(store)
  };
}
