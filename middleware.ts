import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "nx_session";

// Serve the full Nightiex reader at the root URL. The single-file client handles
// its own sign-in screen and calls the authenticated API routes.
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname === "/") {
    const url = req.nextUrl.clone();
    url.pathname = "/nightiex-client.html";
    return NextResponse.rewrite(url);
  }

  const hasCookie = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  if (hasCookie) return NextResponse.next();

  const { pathname, search } = req.nextUrl;
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/", "/home", "/home/:path*", "/account", "/read/:path*"],
};
