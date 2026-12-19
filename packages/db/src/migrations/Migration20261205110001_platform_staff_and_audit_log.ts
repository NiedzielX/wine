import { Migration } from '@mikro-orm/migrations';

/** Slugs that became routes in E14 (`/admin/platform`, `/admin/org/[orgSlug]`; `RESERVED_SLUGS` in core). */
export const E14_RESERVED_SLUGS = ['platform', 'org'];

/**
 * Spec 2026-11-04-platform-admin-and-multi-venue, phase F1: `app_user.is_staff` (platform administrators, Q1),
 * `restaurant.status_version` (the expected version of the life-cycle commands, R7) and the append-only `audit_log` (R12).
 * Additive only (expand): no existing column changes. Stops, before it changes anything, when a restaurant already has a
 * slug the application now reserves (Q9): `/admin/platform` would shadow that restaurant's dashboard. The operator runs
 * `npm run restaurants:check-reserved` before the release and renames such a restaurant first (its QR codes carry the slug).
 */
export class Migration20261205110001_platform_staff_and_audit_log extends Migration {

  override name = 'Migration20261205110001_platform_staff_and_audit_log';

  override async up(): Promise<void> {
    const clash = await this.execute(`select slug from restaurant where slug in (${E14_RESERVED_SLUGS.map((s) => `'${s}'`).join(', ')}) order by slug`);
    if (clash.length > 0) {
      const slugs = clash.map((r) => String(r.slug)).join(', ');
      throw new Error(`Migration ${this.name} stopped: a restaurant already uses a slug that is now reserved for the platform routes (${slugs}). Rename it first (its QR codes carry the slug; npm run restaurants:check-reserved lists them), then run the migration again. Nothing was changed.`);
    }
    this.addSql(`create table "audit_log" ("id" uuid not null, "at" timestamptz not null, "actor_user_id" uuid null, "actor_name" varchar(255) not null, "action" text not null, "target_type" text not null, "target_id" uuid not null, "restaurant_id" uuid null, "organization_id" uuid null, "details" jsonb not null default '{}', primary key ("id"));`);
    this.addSql(`create index "audit_log_at_index" on "audit_log" ("at");`);
    this.addSql(`create index "audit_log_restaurant_id_at_index" on "audit_log" ("restaurant_id", "at");`);

    this.addSql(`alter table "restaurant" add "status_version" int not null default 1;`);

    this.addSql(`alter table "app_user" add "is_staff" boolean not null default false;`);

    this.addSql(`alter table "audit_log" add constraint "audit_log_action_check" check ("action" in ('restaurant.created', 'restaurant.suspended', 'restaurant.reactivated', 'restaurant.archived', 'organization.created', 'organization.renamed', 'organization.restaurant_added', 'organization.restaurant_removed', 'organization.member_added', 'organization.member_removed', 'organization.member_role_changed', 'platform.staff_granted', 'platform.staff_revoked'));`);
    this.addSql(`alter table "audit_log" add constraint "audit_log_target_type_check" check ("target_type" in ('restaurant', 'organization', 'user'));`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "audit_log" cascade;`);

    this.addSql(`alter table "app_user" drop column "is_staff";`);

    this.addSql(`alter table "restaurant" drop column "status_version";`);
  }

}
