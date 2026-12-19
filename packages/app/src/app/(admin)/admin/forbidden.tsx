import { Button } from '@wine-match/ui';
import Link from 'next/link';
import { forbiddenReason } from '@/server/auth';
import { getI18n } from '@/server/i18n';

/**
 * Shown when a signed-in user opens a restaurant they have no access to (403). A member of a paused or archived restaurant
 * sees "Account paused" instead (spec 2026-11-04-platform-admin-and-multi-venue, R6): the same status, no data of the restaurant
 * but its name.
 */
export default async function Forbidden() {
  const { t } = await getI18n();
  const reason = await forbiddenReason();
  if (reason?.suspended) {
    const s = t.admin.suspended;
    return (
      <main className="mx-auto grid min-h-dvh max-w-md place-content-center justify-items-center gap-3 px-6 text-center" data-admin-suspended>
        <h1 className="font-serif text-3xl">{s.title}</h1>
        <p className="text-muted-foreground">{s.text(reason.restaurantName)}</p>
        <Button asChild variant="outline"><Link href="/admin">{s.back}</Link></Button>
      </main>
    );
  }
  const f = t.admin.forbidden;
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center justify-items-center gap-3 px-6 text-center">
      <h1 className="font-serif text-3xl">{f.title}</h1>
      <p className="text-muted-foreground">{f.text}</p>
      <Button asChild variant="outline"><Link href="/admin">{f.back}</Link></Button>
    </main>
  );
}
