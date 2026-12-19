import { Alert, AlertDescription, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn, ErrorMessage, Input, Label } from '@wine-match/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Page, PageHeader } from '../../_components/admin-shell';
import { PrintButton } from '../../_components/print-button';
import './qr-kit.css';
import { requireAccess } from '@/server/auth';
import { getI18n } from '@/server/i18n';
import { env } from '@/server/env';
import { guestUrl } from '@/server/qr';
import { parseQrKit, printBlocked, QR_MAX_TABLES, QR_TEMPLATES, qrKitHref, qrKitLabels, qrKitSheets, type QrTemplate } from '@/server/qr-kit';
import { getRequestScope } from '@/server/request-scope';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.admin.meta.qr };
}

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * A12 — the QR code for the tables, with the printable kit A29 (spec 2026-11-04-restaurant-operations, F4, R16–R18):
 * `?template=tent|sticker|card` (A4 table tent, A4 sheet of 45 mm stickers, A6 card) and `?tables=1…40` ("Table n" printed next to
 * the code; the code and its address are the same for every table, Q15). Printing is switched off while the public address would
 * not open on a guest's phone (R17). Browser print only, no PDF generator (O4). The permission is the one of A12 (`requireAccess`).
 */
export default async function QrPage({ params, searchParams }: Props) {
  const { slug } = await params;
  await requireAccess(slug);
  const setup = await (await getRequestScope()).cradle.adminService.setup(slug);
  if (!setup) notFound();
  const r = setup.restaurant;
  const url = guestUrl(slug);
  const img = `/api/v1/restaurants/${slug}/qr`;
  const blocked = printBlocked(env());
  const choice = parseQrKit(await searchParams);
  const { template } = choice;
  const { t } = await getI18n();
  const m = t.admin.qr;
  const sheets = qrKitSheets(template, qrKitLabels(choice));
  const printLabel = { tent: m.print, sticker: m.printSticker, card: m.printCard }[template];
  const code = `${img}?format=svg&size=640`;

  return (
    <Page>
      <div className="print:hidden">
        <PageHeader title={m.title} description={m.description} actions={<PrintButton disabled={blocked || choice.tablesInvalid !== null}>{printLabel}</PrintButton>} />
        {!setup.published && <Alert className="mb-5"><AlertDescription><span>{m.unpublishedBefore} <Link className="underline" href={`/admin/${slug}/publish`}>{m.unpublishedLink}</Link>{m.unpublishedAfter}</span></AlertDescription></Alert>}
        {blocked && <Alert variant="destructive" className="mb-5" data-print-blocked><AlertDescription><span>{m.localBefore} <code>{url}</code>{m.localAfter} <code>PUBLIC_BASE_URL</code> {m.localEnd}</span></AlertDescription></Alert>}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] print:block">
        <section className="grid min-w-0 content-start gap-3" aria-label={m.templates[template]}>
          <p className="text-sm text-muted-foreground print:hidden" data-pages={sheets.length}>{m.templateNotes[template]} {m.pages(sheets.length)}.</p>
          {blocked && <p className="hidden p-8 text-lg print:block">{m.paperBlocked(url)}</p>}
          <div className={cn('qr-sheets grid gap-6', blocked && 'print:hidden')} data-template={template}>
            {sheets.map((labels, i) => (
              <div key={i} className="qr-sheet font-serif" data-template={template}>
                {template === 'tent' && <Tent name={r.name} line={m.tentLine} scan={m.scan} url={url} code={code} alt={m.alt(r.name)} table={labels[0] === null ? null : m.table(labels[0])} fold={m.fold} />}
                {template === 'card' && <CardFace name={r.name} line={m.tentLine} scan={m.scan} url={url} code={code} alt={m.alt(r.name)} table={labels[0] === null ? null : m.table(labels[0])} />}
                {template === 'sticker' && (
                  <div className="qr-sticker-grid">
                    {labels.map((n, j) => (
                      <div key={j} className="qr-sticker" data-qr-copy data-url={url}>
                        <QrImage src={code} alt={m.alt(r.name)} />
                        <span>{n === null ? r.name : m.table(n)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
        <div className="grid content-start gap-6 print:hidden">
          <Card>
            <CardHeader><CardTitle>{m.kitTitle}</CardTitle><CardDescription>{m.kitText}</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              <nav aria-label={m.kitTitle} className="flex flex-wrap gap-2">
                {QR_TEMPLATES.map((k: QrTemplate) => (
                  <Button key={k} asChild size="sm" variant={k === template ? 'default' : 'outline'}>
                    <Link href={qrKitHref(slug, k, choice.tables)} aria-current={k === template ? 'page' : undefined}>{m.templates[k]}</Link>
                  </Button>
                ))}
              </nav>
              <form method="get" action={`/admin/${slug}/qr`} className="grid gap-2">
                <input type="hidden" name="template" value={template} />
                <Label htmlFor="qr-tables">{m.tablesLabel}</Label>
                <div className="flex flex-wrap gap-2">
                  <Input id="qr-tables" name="tables" type="number" inputMode="numeric" min={1} max={QR_MAX_TABLES} step={1} defaultValue={choice.tables ?? choice.tablesInvalid ?? ''} aria-invalid={choice.tablesInvalid !== null} aria-describedby="qr-tables-hint" className="w-28" />
                  <Button type="submit" variant="outline">{m.tablesApply}</Button>
                  {(choice.tables !== null || choice.tablesInvalid !== null) && <Button asChild variant="ghost"><Link href={qrKitHref(slug, template, null)}>{m.tablesClear}</Link></Button>}
                </div>
                <p id="qr-tables-hint" className="text-sm text-muted-foreground">{m.tablesHint(QR_MAX_TABLES)}</p>
              </form>
              {choice.tablesInvalid !== null && <ErrorMessage compact title={m.tablesInvalidTitle} message={m.tablesInvalid(choice.tablesInvalid, QR_MAX_TABLES)} />}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{m.download}</CardTitle><CardDescription>{m.downloadText}</CardDescription></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline"><a href={`${img}?format=svg&size=1024&download=1`}>SVG</a></Button>
              <Button asChild variant="outline"><a href={`${img}?format=png&size=1024&download=1`}>PNG 1024 px</a></Button>
              <Button asChild variant="outline"><a href={`${img}?format=png&size=2048&download=1`}>PNG 2048 px</a></Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{m.link}</CardTitle><CardDescription>{m.linkText}</CardDescription></CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <code className="break-all rounded-md bg-muted px-3 py-2">{url}</code>
              <div><Button asChild variant="outline" size="sm"><Link href={`/r/${slug}`}>{t.admin.common.openGuestApp}</Link></Button></div>
            </CardContent>
          </Card>
        </div>
      </div>
    </Page>
  );
}

/** The code: an image served by the API, a real SVG (sharp at any print size), always black on white. */
function QrImage({ src, alt }: { src: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="qr-code" src={src} alt={alt} width={320} height={320} />;
}

type FaceProps = { name: string; line: string; scan: string; url: string; code: string; alt: string; table: string | null };

function TentFace({ name, line, scan, url, code, alt, table, upper }: FaceProps & { upper: boolean }) {
  return (
    <div className={cn('qr-tent-face', upper && 'qr-tent-face--upper')} data-qr-copy data-url={url}>
      <QrImage src={code} alt={alt} />
      <div className="grid min-w-0 gap-[1.2cqw]">
        <span className="text-[3.6cqw] leading-tight">{name}</span>
        <p className="text-[2.6cqw] leading-tight">{line}</p>
        <p className="font-sans text-[1.5cqw]">{scan}</p>
        {table && <b className="font-sans text-[2.8cqw] font-semibold" data-table-label>{table}</b>}
        <small className="break-all font-sans text-[1.1cqw]">{url}</small>
      </div>
    </div>
  );
}

/** A4 landscape folded in half along its long side: the same face on both sides of the table, the upper one upside down. */
function Tent(props: FaceProps & { fold: string }) {
  const { fold, ...face } = props;
  return (
    <>
      <TentFace {...face} upper />
      <div className="qr-fold" aria-hidden><span>{fold}</span></div>
      <TentFace {...face} upper={false} />
    </>
  );
}

function CardFace({ name, line, scan, url, code, alt, table }: FaceProps) {
  return (
    <div className="qr-card" data-qr-copy data-url={url}>
      <span className="text-[7cqw] leading-tight">{name}</span>
      <p className="max-w-[80cqw] text-[5cqw] leading-tight">{line}</p>
      <QrImage src={code} alt={alt} />
      <p className="font-sans text-[3.4cqw]">{scan}</p>
      {table && <b className="font-sans text-[6cqw] font-semibold" data-table-label>{table}</b>}
      <small className="break-all font-sans text-[2.4cqw]">{url}</small>
    </div>
  );
}
