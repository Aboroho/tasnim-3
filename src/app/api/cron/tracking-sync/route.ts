import { NextResponse } from "next/server";
import { runTrackingSync } from "@/server/jobs/tracking-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authorization = request.headers.get("authorization") ?? "";
  const provided = authorization.replace(/^Bearer\s+/i, "").trim() || (request.headers.get("x-cron-secret") ?? "").trim();
  return provided === secret;
}

export async function GET(request: Request) {
  if (!authorised(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runTrackingSync();
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("tracking sync failed", error);
    return NextResponse.json({ ran: false, message: "Tracking sync failed." }, { status: 500 });
  }
}

export const POST = GET;
