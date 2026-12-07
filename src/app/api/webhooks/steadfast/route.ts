import { NextResponse } from "next/server";
import { handleSteadfastWebhook } from "@/server/services/courier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Steadfast webhook receiver.
 *
 * Verifies the bearer token (and HMAC signature when the header is present),
 * persists the raw event idempotently, then applies it. Always answers fast with
 * JSON so the provider does not retry on our processing quirks.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  try {
    const result = await handleSteadfastWebhook({ rawBody, headers: request.headers });
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (error) {
    console.error("steadfast webhook failed", error);
    return NextResponse.json({ status: "error", message: "Webhook processing failed." }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json(
    { status: "error", message: "Use POST for Steadfast webhook deliveries." },
    { status: 405, headers: { Allow: "POST" } },
  );
}
