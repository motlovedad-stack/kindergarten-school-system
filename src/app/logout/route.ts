import { NextResponse, type NextRequest } from "next/server";
import { getAuthProvider } from "@/lib/auth";

/** Used when a session has expired or was disabled: clears cookies and returns to login. */
export async function GET(req: NextRequest) {
  await getAuthProvider().signOut().catch(() => undefined);
  const url = new URL("/login", req.url);
  if (req.nextUrl.searchParams.get("reason") === "expired") url.searchParams.set("expired", "1");
  return NextResponse.redirect(url);
}
