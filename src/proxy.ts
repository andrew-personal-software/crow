import { type NextRequest, NextResponse } from "next/server";
import { VERSION, VERSION_HEADER, compareVersions } from "@/lib/version";

/** Rejects API calls from CLIs on a different major version. Sign-in is checked in each route. */
export function proxy(req: NextRequest) {
  const headers = { [VERSION_HEADER]: VERSION };
  const path = req.nextUrl.pathname;
  const client = req.headers.get(VERSION_HEADER);
  if (client && path.startsWith("/api/") && path !== "/api/version" && compareVersions(client, VERSION) === "incompatible") {
    const error = `client version ${client} is incompatible with server version ${VERSION}. Run: crow upgrade`;
    return Response.json({ error }, { status: 426, headers });
  }
  return NextResponse.next({ headers });
}

export const config = { matcher: ["/api/:path*", "/cli/:path*"] };
