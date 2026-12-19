import { Alert, AlertDescription, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@wine-match/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { login } from '../auth-actions';
import { DemoAccountForm } from '../_components/demo-account';
import { languageTitles } from '../_components/admin-shell';
import { LanguageSwitch } from '../_components/language-switch';
import { getPrincipal, safeNext } from '@/server/auth';
import { demoAccounts, isInteractiveDemo } from '@/server/demo-entry';
import { env } from '@/server/env';
import { getI18n } from '@/server/i18n';
import { getRequestScope } from '@/server/request-scope';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  // the demo instances are not for search engines on any page (E22 R11; interactive: spec 2026-11-16-interactive-demo-entry R7), the sign-in page included
  return { title: (await getI18n()).t.admin.meta.signIn, ...(env().showcaseMode === 'demo' || isInteractiveDemo() ? { robots: { index: false, follow: false } } : {}) };
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const ERROR_CODES = ['invalid_credentials', 'no_panel_access', 'unexpected', 'showcase_read_only', 'rate_limited'] as const;
const NOTICE_CODES = ['account_created'] as const;

/** A0 — sign in. One message for every failed attempt, so it cannot be used to find accounts. */
export default async function LoginPage({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === 'string' ? sp.next : null);
  const principal = await getPrincipal();
  // `/admin` sends a signed-in account without a dashboard (platform staff before E14 F2, a deactivated member) here with
  // `no_panel_access`; sending it back to `/admin` would loop, so that visit shows the page with its message instead
  if (principal && sp.error !== 'no_panel_access') redirect(next ?? '/admin');
  const { locale, t } = await getI18n();
  const l = t.admin.login;
  // the public demo is read-only (E22 Q5): no form, no password anywhere on the page, a way back to the guide
  const readOnly = env().showcaseMode === 'demo';
  const error = readOnly ? 'showcase_read_only' : typeof sp.error === 'string' ? sp.error : '';
  const message = error ? l.errors[ERROR_CODES.find((c) => c === error) ?? 'unexpected'] : '';
  const notice = typeof sp.notice === 'string' ? NOTICE_CODES.find((c) => c === sp.notice) : undefined;
  // the interactive demo (spec 2026-11-16-interactive-demo-entry, R3, R6): only the accounts that really exist here, with no hash and no password
  const demo = readOnly ? [] : await demoAccounts((await getRequestScope()).cradle.authService);
  const back = next ? `/admin/login?next=${encodeURIComponent(next)}` : '/admin/login';

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-primary p-12 text-primary-foreground lg:flex">
        <span className="font-serif text-2xl">Wine Match</span>
        <div>
          <h1 className="max-w-[14ch] font-serif text-5xl leading-[1.05]">{l.brandTitle}</h1>
          <p className="mt-5 max-w-[40ch] opacity-80">{l.brandText}</p>
        </div>
        <small className="opacity-60">{l.brandFooter}</small>
      </section>
      <section className="relative grid grid-cols-[minmax(0,1fr)] place-items-center px-6 py-16">
        <LanguageSwitch locale={locale} back={back} label={t.admin.language.label} titles={languageTitles(t)} className="absolute top-4 right-4" />
        <div className="w-full max-w-sm">
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="font-serif text-3xl font-normal">{l.title}</CardTitle>
            <CardDescription>{l.description}</CardDescription>
          </CardHeader>
          <CardContent>
            {readOnly ? (
              <div className="grid gap-4">
                <Alert role="status"><AlertDescription>{message}</AlertDescription></Alert>
                <Link href={`/demo?lang=${locale}`} className="text-sm font-medium underline underline-offset-4">{l.showcaseBack}</Link>
              </div>
            ) : (
            <form action={login} className="grid gap-4">
              {next && <input type="hidden" name="next" value={next} />}
              {message && <Alert variant="destructive" role="alert"><AlertDescription>{message}</AlertDescription></Alert>}
              {!message && notice && <Alert role="status"><AlertDescription>{l.notices[notice]}</AlertDescription></Alert>}
              <div className="grid gap-1.5"><Label htmlFor="email">{l.email}</Label><Input id="email" name="email" type="email" autoComplete="username" required autoFocus /></div>
              <div className="grid gap-1.5"><Label htmlFor="password">{l.password}</Label><Input id="password" name="password" type="password" autoComplete="current-password" required /></div>
              <Button type="submit">{l.submit}</Button>
            </form>
            )}
          </CardContent>
        </Card>
        {demo.length > 0 && (
          <Card data-demo-accounts className="mt-6 w-full">
            <CardHeader>
              <CardTitle className="font-serif text-xl font-normal">{l.demo.title}</CardTitle>
              <CardDescription>{l.demo.text}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              {demo.map((a) => (
                <DemoAccountForm key={a.key} account={a} locale={locale} label={l.demo.signInAs(a.name, t.admin.roles[a.role])} emailLabel={l.email} passwordLabel={l.password} />
              ))}
              <p data-demo-lock className="text-sm text-muted-foreground">{l.demo.lock}</p>
              <Link href={`/start?lang=${locale}`} className="text-sm font-medium underline underline-offset-4">{l.demo.start}</Link>
            </CardContent>
          </Card>
        )}
        </div>
      </section>
    </main>
  );
}
