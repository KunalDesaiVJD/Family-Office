import { NextResponse, type NextRequest } from "next/server";

// The same code runs in two places:
//
// 1. Vercel (FWOS_UPSTREAM_ORIGIN set). Vercel holds no data. Every request is
//    passed through, unchanged, to the portal on the office PC via its secure
//    tunnel, with a shared secret header so the PC knows it came from here.
//
// 2. The office PC (FWOS_PROXY_SECRET set). Requests without that secret are
//    refused, so the tunnel address cannot be used to skip the Vercel site.
//    The app layout then checks the session against the database (password
//    and 2FA passed, not expired or revoked) on every page.

const PROXY_SECRET_HEADER = "x-fwos-proxy-secret";

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function middleware(request: NextRequest) {
  const upstream = process.env.FWOS_UPSTREAM_ORIGIN;
  if (upstream) {
    const secret = process.env.FWOS_UPSTREAM_SECRET ?? "";
    const target = new URL(request.nextUrl.pathname + request.nextUrl.search, upstream);
    const headers = new Headers(request.headers);
    headers.set(PROXY_SECRET_HEADER, secret);
    return NextResponse.rewrite(target, { request: { headers } });
  }

  const expected = process.env.FWOS_PROXY_SECRET;
  if (expected) {
    const given = request.headers.get(PROXY_SECRET_HEADER) ?? "";
    if (!safeEqual(given, expected)) {
      return new NextResponse("Open the portal through the family website.", { status: 403 });
    }
  }

  // Signed-out visitors are sent to /login by the app layout (requireSession),
  // whose redirect is relative and so stays on whichever site the browser uses.
  return NextResponse.next();
}

export const config = {
  // Every path except the build's fixed JS and CSS files (/_next/static):
  // on Vercel all of it is proxied and on the PC all of it must carry the
  // proxy secret. The static files hold no data; Vercel serves its own copy
  // and falls back to the PC (see next.config.mjs).
  matcher: ["/((?!_next/static/).*)"],
};
