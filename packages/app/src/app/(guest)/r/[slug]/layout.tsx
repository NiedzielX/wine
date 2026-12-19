import type { Metadata, Viewport } from 'next';
import { cache, type CSSProperties, type ReactNode } from 'react';
import { themeColor, themeCssVars } from '@wine-match/core';
import { getI18n } from '@/server/i18n';
import { getRequestScope } from '@/server/request-scope';

type Props = { params: Promise<{ slug: string }> };

/**
 * One lookup per request for the layout, its metadata and its viewport: the guest gate (spec 2026-11-04-platform-admin-and-multi-venue,
 * R5). A paused or archived restaurant has no theme here (G15 uses the default look, R17b).
 */
const accessOf = cache(async (slug: string) => (await getRequestScope()).cradle.restaurantService.guestAccess(slug));
const themeOf = async (slug: string) => {
  const access = await accessOf(slug);
  return access?.available ? access.theme : null;
};

/**
 * A restaurant in demo mode (R6) is not indexed, whatever the instance, nor is a paused or archived one (G15, E14 Q4);
 * otherwise the root guest layout decides.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const access = await accessOf((await params).slug);
  const noindex = access && (!access.available || access.theme?.demoSince);
  return noindex ? { robots: { index: false, follow: false } } : {};
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  return { themeColor: themeColor(await themeOf((await params).slug)) };
}

/**
 * Every page of one restaurant (spec 2026-12-04-il-padrino-tenant, R4–R6): the restaurant's theme as CSS custom properties
 * on this container (none without a theme, so the page looks as before), and the footer with our mark, "DEMO · BeyondWine"
 * while the restaurant is a demo. An unknown slug renders no theme; its page answers 404 itself.
 */
export default async function RestaurantLayout({ children, params }: Props & { children: ReactNode }) {
  const theme = await themeOf((await params).slug);
  const { t } = await getI18n();
  return (
    <div
      className="flex flex-1 flex-col"
      style={theme ? (themeCssVars(theme) as CSSProperties) : undefined}
      data-theme-heading={theme?.headingFont === 'serif-italic' ? 'serif-italic' : undefined}
    >
      {children}
      <footer className="px-5 pt-2 pb-[calc(16px+env(safe-area-inset-bottom))] text-center text-caption tracking-wide text-ink-3">
        <span data-brand-mark={theme?.demoSince ? 'demo' : 'brand'}>{theme?.demoSince ? t.common.brand.demoMark : t.common.brand.mark}</span>
      </footer>
    </div>
  );
}
