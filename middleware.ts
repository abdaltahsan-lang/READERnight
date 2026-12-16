import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "nx_session";

// The landing page is public. Require a session only for private library routes.
export function middleware(req: NextRequest) {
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
  matcher: ["/home", "/home/:path*", "/account", "/read/:path*"],
};
