import { DishEntity, DishProfileEmbeddable } from './catalog/dish';
import { GuestInteractionEntity } from './guests/guest-interaction';
import { ImportJobEntity } from './imports/import-job';
import { OpportunityDismissalEntity } from './opportunities/opportunity-dismissal';
import { RecommendationCodeEntity } from './recommendations/recommendation-code';
import { SalesRecordEntity } from './sales/sales-record';
import { PairingEntity } from './pairings/pairing';
import { PublishedVersionEntity } from './publishing/published-version';
import { RestaurantEntity } from './restaurants/restaurant';
import { SommelierDecisionEntity } from './pairings/sommelier-decision';
import { AuthEventEntity, AuthTokenEntity, MembershipEntity, SessionEntity, UserEntity } from './auth/user';
import { WineEntity, WineProfileEmbeddable } from './catalog/wine';
import { ProfileEditEntity } from './catalog/profile-edit';
import { CatalogEditEntity } from './catalog/catalog-edit';
import { RestaurantPickEntity } from './catalog/restaurant-pick';
import { PickEditEntity } from './catalog/pick-edit';
import { ProofLaunchDayEntity } from './restaurants/proof-launch-day';
import { RateLimitBucketEntity } from './ratelimit/rate-limit-bucket';
import { AuditLogEntity } from './platform/audit-log';

export * from './restaurants/restaurant';
export * from './restaurants/proof-launch-day';
export * from './catalog/dish';
export * from './catalog/wine';
export * from './catalog/profile-edit';
export * from './catalog/catalog-edit';
export * from './catalog/restaurant-pick';
export * from './catalog/pick-edit';
export * from './pairings/pairing';
export * from './publishing/published-version';
export * from './pairings/sommelier-decision';
export * from './guests/guest-interaction';
export * from './imports/import-job';
export * from './auth/user';
export * from './opportunities/opportunity-dismissal';
export * from './recommendations/recommendation-code';
export * from './sales/sales-record';
export * from './ratelimit/rate-limit-bucket';
export * from './platform/audit-log';

/** Every entity and embeddable known to the ORM. Register new entities here. */
export const ENTITIES = [
  RestaurantEntity, DishEntity, DishProfileEmbeddable, WineEntity, WineProfileEmbeddable,
  PairingEntity, PublishedVersionEntity, SommelierDecisionEntity, GuestInteractionEntity, ImportJobEntity,
  UserEntity, MembershipEntity, SessionEntity, OpportunityDismissalEntity, RecommendationCodeEntity, SalesRecordEntity, AuthEventEntity, AuthTokenEntity,
  RateLimitBucketEntity, ProfileEditEntity, CatalogEditEntity, RestaurantPickEntity, PickEditEntity, ProofLaunchDayEntity, AuditLogEntity
];
