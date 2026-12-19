import { defineEntity, p, type InferEntity } from '@mikro-orm/postgresql';
import type { RestaurantSettings, RestaurantTranslations } from '@wine-match/core';

export const RestaurantEntity = defineEntity({
  name: 'Restaurant',
  tableName: 'restaurant',
  properties: {
    id: p.uuid().primary(),
    slug: p.string().length(40).unique(),
    name: p.string(),
    tagline: p.string().default(''),
    address: p.string().default(''),
    city: p.string().default(''),
    currency: p.string().length(3).default('PLN'),
    wineDirector: p.string(),
    settings: p.json<RestaurantSettings>(),
    status: p.enum(['onboarding', 'active', 'paused', 'archived'] as const).default('onboarding'),
    /**
     * the `expectedVersion` of the life-cycle commands (spec 2026-11-04-platform-admin-and-multi-venue, R7): raised only by a
     * status change (`PgPlatformWriteRepository`), never by an edit of the restaurant's details, so those give no false conflicts
     */
    statusVersion: p.integer().default(1),
    publishedAt: p.datetime().nullable(),
    externalRefs: p.json<Record<string, string>>().nullable(),
    /** the language of the base content fields, `pl` or `en` (spec 2026-10-15-bilingual-content, R2) */
    contentLocale: p.text().default('en'),
    /** tagline and city in other languages */
    translations: p.json<RestaurantTranslations>().defaultRaw(`'{}'`),
    createdAt: p.datetime().onCreate(() => new Date()),
    updatedAt: p.datetime().onCreate(() => new Date()).onUpdate(() => new Date())
  }
});

export type RestaurantRow = InferEntity<typeof RestaurantEntity>;
