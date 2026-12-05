import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getAuthProvider } from "@/lib/auth";
import { log, errorInfo } from "@/lib/logger";

/**
 * Daily Vercel Cron (see vercel.json). Makes one Supabase Auth call so a free-tier project
 * is never paused for inactivity (e.g. during Tết). Protected by CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected)))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    await getAuthProvider().ping();
    return NextResponse.json({ ok: true });
  } catch (e) {
    log.error("cron.keepalive_failed", errorInfo(e));
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
