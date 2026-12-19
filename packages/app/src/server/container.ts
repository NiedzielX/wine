import { asClass, asFunction, asValue, createContainer, InjectionMode, type AwilixContainer } from 'awilix';
import type { DbCradle } from '@wine-match/db';
import { randomUUID } from 'node:crypto';
import {
  AdminService, AnalyticsService, AuthService, CatalogService, DEFAULT_AUTH_CONFIG, DEFAULT_RATE_LIMIT_MAX_CLIENTS, DEFAULT_RATE_LIMIT_RULES, ImportService, MemoryAuthRepository, MemorySystemHealth, OpportunityService, RestaurantService, MemoryStore, PublishService, RecommendationCodeService, RecommendationService, SalesKpiService,
  InvitationService, LogThrottle, MemoryRateLimiter, RateLimitGuard, SommelierService, TeamService, TranslationService, ProfileService, ProfilePreviewService, CatalogEditService, PicksService, PicksSimulationService, ProofReportService, UsageEventService, buildDemoDataset, createMemoryRepositories, type AuthConfig, type AuthRepository, type Clock, type IdGenerator, type ImportFileParser, type Logger,
  type PasswordHasher, type RateLimiter, type RateLimitRules, type Repositories, type SessionTokens, type SystemHealth
} from '@wine-match/core';
import { NodeSessionTokens, ScryptPasswordHasher } from '@wine-match/db/auth';
import { env } from './env';
import { logger } from './logger';

/**
 * Composition root (the only place that knows concrete implementations).
 *
 * Lifetimes:
 *  - singleton: ORM / connection pool, memory store
 *  - scoped:    EntityManager fork, repositories, services — one set per request
 *
 * DATA_SOURCE=memory (default) uses the Halka demo data; DATA_SOURCE=postgres uses @wine-match/db.
 */
export interface Cradle extends Repositories, Partial<DbCradle> {
  clock: Clock;
  idGenerator: IdGenerator;
  authRepository: AuthRepository;
  passwordHasher: PasswordHasher;
  sessionTokens: SessionTokens;
  authConfig: AuthConfig;
  authService: AuthService;
  importFileParser: ImportFileParser;
  importService: ImportService;
  restaurantService: RestaurantService;
  recommendationService: RecommendationService;
  catalogService: CatalogService;
  adminService: AdminService;
  analyticsService: AnalyticsService;
  sommelierService: SommelierService;
  publishService: PublishService;
  opportunityService: OpportunityService;
  translationService: TranslationService;
  profileService: ProfileService;
  profilePreviewService: ProfilePreviewService;
  catalogEditService: CatalogEditService;
  picksService: PicksService;
  proofReportService: ProofReportService;
  picksSimulationService: PicksSimulationService;
  usageEventService: UsageEventService;
  recommendationCodeService: RecommendationCodeService;
  salesKpiService: SalesKpiService;
  teamService: TeamService;
  invitationService: InvitationService;
  logger: Logger;
  /** whether the database answers (GET /api/v1/health) */
  systemHealth: SystemHealth;
  /** request limit counters (spec E21 F3): PostgreSQL, shared by every instance, or one process's memory */
  rateLimiter: RateLimiter;
  rateLimitRules: RateLimitRules;
  rateLimitMaxClients: number;
  rateLimitLogThrottle: LogThrottle;
  rateLimitGuard: RateLimitGuard;
}

export type DataSource = 'memory' | 'postgres';

export function dataSource(): DataSource {
  return env().dataSource;
}

const globalForDi = globalThis as unknown as { __wineMatchContainer?: Promise<AwilixContainer<Cradle>> };

async function buildContainer(): Promise<AwilixContainer<Cradle>> {
  const container = createContainer<Cradle>({ injectionMode: InjectionMode.PROXY, strict: true });

  container.register({
    recommendationService: asClass(RecommendationService).scoped(),
    catalogService: asClass(CatalogService).scoped(),
    adminService: asClass(AdminService).scoped(),
    // the KPI dashboard's read service (spec 2026-10-15-kpi-dashboard): both data sources, like every service
    analyticsService: asClass(AnalyticsService).scoped(),
    sommelierService: asClass(SommelierService).scoped(),
    authService: asClass(AuthService).scoped(),
    importService: asClass(ImportService).scoped(),
    restaurantService: asClass(RestaurantService).scoped(),
    // loaded on first use: the PDF and spreadsheet libraries are not needed by guest pages
    importFileParser: asValue<ImportFileParser>({ parse: async (file) => new (await import('@wine-match/db/import')).NodeImportFileParser().parse(file) }),
    publishService: asClass(PublishService).scoped(),
    opportunityService: asClass(OpportunityService).scoped(),
    translationService: asClass(TranslationService).scoped(),
    profileService: asClass(ProfileService).scoped(),
    profilePreviewService: asClass(ProfilePreviewService).scoped(),
    catalogEditService: asClass(CatalogEditService).scoped(),
    picksService: asClass(PicksService).scoped(),
    proofReportService: asClass(ProofReportService).scoped(),
    picksSimulationService: asClass(PicksSimulationService).scoped(),
    usageEventService: asClass(UsageEventService).scoped(),
    recommendationCodeService: asClass(RecommendationCodeService).scoped(),
    salesKpiService: asClass(SalesKpiService).scoped(),
    teamService: asClass(TeamService).scoped(),
    invitationService: asClass(InvitationService).scoped(),
    // request limits (spec E21 F3): the rules from RATE_LIMITS over the defaults, the guard per request
    rateLimitRules: asFunction(() => env().rateLimitRules ?? DEFAULT_RATE_LIMIT_RULES).scoped(),
    rateLimitMaxClients: asFunction(() => env().rateLimitMaxClients ?? DEFAULT_RATE_LIMIT_MAX_CLIENTS).scoped(),
    // one per process: the limiter's warnings (store down, client ceiling reached) at most once a minute, whatever the flood
    rateLimitLogThrottle: asValue(new LogThrottle(60_000)),
    rateLimitGuard: asClass(RateLimitGuard).scoped(),
    // the application's logger, for services that report without failing (recommendation codes)
    logger: asValue<Logger>(logger),
    // time and identity come from outside so core stays deterministic and testable
    clock: asValue<Clock>({ now: () => new Date() }),
    idGenerator: asValue<IdGenerator>({ uuid: () => randomUUID() }),
    // scrypt hasher (with a dummy hash for unknown accounts, so timing does not reveal them) and session tokens
    passwordHasher: asValue<PasswordHasher>(await ScryptPasswordHasher.create()),
    sessionTokens: asValue<SessionTokens>(new NodeSessionTokens()),
    authConfig: asValue<AuthConfig>(DEFAULT_AUTH_CONFIG)
  });

  if (dataSource() === 'postgres') {
    // Imported lazily so DATA_SOURCE=memory never opens a database pool.
    const db = await import('@wine-match/db');
    const orm = await db.getOrm();
    container.register({
      orm: asValue(orm),
      em: asFunction(() => orm.em.fork()).scoped(),
      restaurantRepository: asClass(db.PgRestaurantRepository).scoped(),
      dishRepository: asClass(db.PgDishRepository).scoped(),
      wineRepository: asClass(db.PgWineRepository).scoped(),
      pairingRepository: asClass(db.PgPairingRepository).scoped(),
      pairingWriteRepository: asClass(db.PgPairingWriteRepository).scoped(),
      wineWriteRepository: asClass(db.PgWineWriteRepository).scoped(),
      restaurantWriteRepository: asClass(db.PgRestaurantWriteRepository).scoped(),
      publishRepository: asClass(db.PgPublishRepository).scoped(),
      contentWriteRepository: asClass(db.PgContentWriteRepository).scoped(),
      profileWriteRepository: asClass(db.PgProfileWriteRepository).scoped(),
      catalogWriteRepository: asClass(db.PgCatalogWriteRepository).scoped(),
      catalogEditRepository: asClass(db.PgCatalogEditRepository).scoped(),
      picksRepository: asClass(db.PgPicksRepository).scoped(),
      authRepository: asClass(db.PgAuthRepository).scoped(),
      importRepository: asClass(db.PgImportRepository).scoped(),
      opportunityDismissalRepository: asClass(db.PgOpportunityDismissalRepository).scoped(),
      guestInteractionRepository: asClass(db.PgGuestInteractionRepository).scoped(),
      recommendationCodeRepository: asClass(db.PgRecommendationCodeRepository).scoped(),
      salesRepository: asClass(db.PgSalesRepository).scoped(),
      proofLaunchRepository: asClass(db.PgProofLaunchRepository).scoped(),
      systemHealth: asClass(db.PgSystemHealth).scoped(),
      rateLimiter: asClass(db.PgRateLimiter).scoped(),
      teamRepository: asClass(db.PgTeamRepository).scoped(),
      authAuditRepository: asClass(db.PgAuthAuditRepository).scoped(),
      invitationRepository: asClass(db.PgInvitationRepository).scoped(),
      // the platform trail is read-only here; its retention port (`PgAuditRetentionRepository`) is never registered (E14 Q12, AC5)
      auditLogRepository: asClass(db.PgAuditLogRepository).scoped(),
      platformWriteRepository: asClass(db.PgPlatformWriteRepository).scoped()
    });
  } else {
    const dataset = buildDemoDataset({ ids: 'uuid' });
    // the public demo instance loads NO accounts: the published demo password must not exist there, whatever a route does (E22 R9)
    const store = MemoryStore.from(env().showcaseMode === 'demo' ? { ...dataset, users: [] } : dataset);
    const repos = createMemoryRepositories(store);
    container.register({
      restaurantRepository: asValue(repos.restaurantRepository),
      dishRepository: asValue(repos.dishRepository),
      wineRepository: asValue(repos.wineRepository),
      pairingRepository: asValue(repos.pairingRepository),
      pairingWriteRepository: asValue(repos.pairingWriteRepository),
      wineWriteRepository: asValue(repos.wineWriteRepository),
      restaurantWriteRepository: asValue(repos.restaurantWriteRepository),
      publishRepository: asValue(repos.publishRepository),
      contentWriteRepository: asValue(repos.contentWriteRepository),
      profileWriteRepository: asValue(repos.profileWriteRepository),
      catalogWriteRepository: asValue(repos.catalogWriteRepository),
      catalogEditRepository: asValue(repos.catalogEditRepository),
      picksRepository: asValue(repos.picksRepository),
      authRepository: asValue<AuthRepository>(new MemoryAuthRepository(store)),
      importRepository: asValue(repos.importRepository),
      opportunityDismissalRepository: asValue(repos.opportunityDismissalRepository),
      guestInteractionRepository: asValue(repos.guestInteractionRepository),
      recommendationCodeRepository: asValue(repos.recommendationCodeRepository),
      salesRepository: asValue(repos.salesRepository),
      proofLaunchRepository: asValue(repos.proofLaunchRepository),
      systemHealth: asValue<SystemHealth>(new MemorySystemHealth()),
      // one process, bounded (MAX_MEMORY_RATE_LIMIT_ENTRIES): the counters live as long as the container
      rateLimiter: asValue<RateLimiter>(new MemoryRateLimiter(undefined, env().rateLimitMaxClients ?? DEFAULT_RATE_LIMIT_MAX_CLIENTS)),
      teamRepository: asValue(repos.teamRepository),
      authAuditRepository: asValue(repos.authAuditRepository),
      invitationRepository: asValue(repos.invitationRepository),
      auditLogRepository: asValue(repos.auditLogRepository),
      platformWriteRepository: asValue(repos.platformWriteRepository)
    });
  }
  return container;
}

/** Root container, created once per process (cached on globalThis for Next.js dev reloads). */
export function getContainer(): Promise<AwilixContainer<Cradle>> {
  const pending = (globalForDi.__wineMatchContainer ??= buildContainer());
  // A build that fails is NOT remembered: the next request builds again instead of answering with the old failure for the life of
  // the process (spec 2026-10-15-production-deployment, R3 and Q5). MikroORM.init itself does not connect, so a database that is down
  // shows at the first query, not here; recovery of the connection is the pool's (see PgSystemHealth tests); this covers every other build failure.
  pending.catch(() => {
    if (globalForDi.__wineMatchContainer === pending) delete globalForDi.__wineMatchContainer;
  });
  return pending;
}

/** A fresh request scope. Resolve services from it, never from the root container. */
export async function createRequestScope(): Promise<AwilixContainer<Cradle>> {
  return (await getContainer()).createScope();
}
