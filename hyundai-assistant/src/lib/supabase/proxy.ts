import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/signup", "/auth"];
const CACHE_HEADERS = ["cache-control", "expires", "pragma"] as const;

function isPublic(pathname: string) {
  if (pathname === "/") return true; // landing page
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Refreshes the Supabase session cookie on every request and redirects
 * signed-out users to /login. Real authorization still happens in each
 * page/route via getClaims() and in the database via RLS.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
          // Stop CDNs from caching a response that carries a session cookie.
          Object.entries(headers ?? {}).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value),
          );
        },
      },
    },
  );

  // Do not run code between createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims?.sub;
  const { pathname } = request.nextUrl;

  const redirectTo = (path: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = path === "/login" && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
    const res = NextResponse.redirect(url);
    // Carry refreshed cookies and cache headers onto the new response.
    supabaseResponse.cookies.getAll().forEach((cookie) => res.cookies.set(cookie));
    for (const h of CACHE_HEADERS) {
      const v = supabaseResponse.headers.get(h);
      if (v) res.headers.set(h, v);
    }
    return res;
  };

  // Server-to-server continuation of brochure processing. The route verifies the HMAC itself.
  const internalProcessCall =
    /^\/api\/documents\/[0-9a-f-]{36}\/process$/i.test(pathname) &&
    request.headers.has("x-internal-signature");

  if (!signedIn && !isPublic(pathname) && !internalProcessCall) {
    // API routes get a 401 instead of an HTML redirect.
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return redirectTo("/login");
  }

  if (signedIn && (pathname === "/login" || pathname === "/signup")) {
    return redirectTo("/chat");
  }

  return supabaseResponse;
}
