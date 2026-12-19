import { isServable } from '@wine-match/core';
import { redirect } from 'next/navigation';
import { getPrincipal } from '@/server/auth';

export const dynamic = 'force-dynamic';

/** /admin: sign in, or go to the first restaurant the user can manage. */
export default async function AdminHome() {
  const principal = await getPrincipal();
  if (!principal) redirect('/admin/login');
  // a restaurant that serves first; a paused or archived one only when there is no other (it shows "Account paused", spec E14 R6)
  const panels = principal.memberships.filter((m) => m.role !== 'waiter');
  const first = panels.find((m) => isServable(m.restaurantStatus)) ?? panels[0];
  if (!first) redirect('/admin/login?error=no_panel_access');
  redirect(`/admin/${first.restaurantSlug}`);
}
