import { reviewConfigReady } from './lib/supabase/public-config.mjs';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Session refresh + protected-route redirects (Phase 3/5).
 *
 * The middleware refreshes Supabase auth cookies on every matched request.
 * It is a CONVENIENCE boundary only — every protected page, API route and
 * the database RLS independently verify identity and role. When Supabase is
 * not configured the middleware is a no-op and protected routes still deny
 * access server-side (honest disabled state).
 */
const PROTECTED_PREFIXES = ['/admin', '/review', '/account'];

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const path = request.nextUrl.pathname;

  if (!url || !key || !reviewConfigReady(url,key,process.env.NEXT_PUBLIC_REVIEW_WORKFLOW_ENABLED)) {
    // Unconfigured: no session to refresh; pages enforce their own denial.
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    redirectUrl.searchParams.set('next', path);
    return NextResponse.redirect(redirectUrl);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|samples|reports|api/evidence).*)'],
};
