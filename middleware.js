import { NextResponse } from 'next/server';

// Simple password gate for the whole app (set APP_PASSWORD). Webhooks stay open; they verify their own signatures.
export function middleware(req) {
  const pw = process.env.APP_PASSWORD;
  if (!pw || req.nextUrl.pathname.startsWith('/api/webhooks')) return NextResponse.next();
  const h = req.headers.get('authorization') || '';
  if (h.startsWith('Basic ')) {
    const [, pass] = atob(h.slice(6)).split(':');
    if (pass === pw) return NextResponse.next();
  }
  return new NextResponse('Sign in required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="The Closer"' } });
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
