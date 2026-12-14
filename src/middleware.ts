import { NextResponse, type NextRequest } from "next/server";

// Cheap first gate: no session cookie means straight to /login. The app
// layout then checks the session itself against the database (password and
// 2FA passed, not expired or revoked), so a forged cookie gets nowhere.
export function middleware(request: NextRequest) {
  if (request.cookies.has("fwos_session")) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except sign-in, Next internals and public assets.
  matcher: ["/((?!login|access-denied|_next/|icon|apple-icon|manifest|favicon|icons/).*)"],
};
