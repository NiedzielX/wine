'use client';

import { Button } from '@wine-match/ui';

/**
 * Opens the browser's print dialog (a client component only for window.print). `disabled`: the page says why next to it (A29, R17:
 * a QR code with an address a guest cannot open must not be printed).
 */
export function PrintButton({ children, disabled = false }: { children: React.ReactNode; disabled?: boolean }) {
  return <Button type="button" data-print-button disabled={disabled} onClick={() => window.print()}>{children}</Button>;
}
