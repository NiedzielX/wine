import { NextResponse, type NextRequest } from 'next/server';
import { handle } from '@/server/api-auth';

export const dynamic = 'force-dynamic';

/** GET /api/v1/auth/me → the signed-in user, their restaurants (with each restaurant's status) and roles, the platform role (spec E14 R1, additive) and the CSRF token for changes. */
export async function GET(req: NextRequest) {
  return handle(req, { route: '/api/v1/auth/me', write: false }, async ({ principal }) =>
    NextResponse.json({ user: principal.user, memberships: principal.memberships, platform: principal.platform, csrfToken: principal.session.csrfToken, expiresAt: principal.session.expiresAt }));
}
