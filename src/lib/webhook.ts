import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Steadfast webhook verification: bearer token in the Authorization header and,
 * when the provider sends it, an HMAC-SHA256 hex signature of the raw body keyed
 * with the same token. Signature enforcement is opt-in via
 * STEADFAST_WEBHOOK_REQUIRE_SIGNATURE so a provider rollout cannot lock us out.
 */
export function verifyWebhookSignature(input: {
  rawBody: string;
  headers: Headers;
}): { authorized: boolean; signatureValid: boolean; reason?: string } {
  const token = process.env.STEADFAST_WEBHOOK_TOKEN?.trim();
  if (!token) return { authorized: false, signatureValid: false, reason: "Webhook token is not configured." };

  const authorization = input.headers.get("authorization") ?? "";
  const provided = authorization.replace(/^Bearer\s+/i, "").trim();
  const expected = token;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  const bearerOk =
    providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);

  if (!bearerOk) return { authorized: false, signatureValid: false, reason: "Invalid bearer token." };

  const signature = input.headers.get("x-signature")?.trim();
  const requireSignature = process.env.STEADFAST_WEBHOOK_REQUIRE_SIGNATURE === "true";

  if (!signature) {
    return {
      authorized: !requireSignature,
      signatureValid: false,
      reason: requireSignature ? "Missing X-Signature header." : undefined,
    };
  }

  // Steadfast documents HMAC-SHA256 of the raw body keyed with the webhook token.
  const expectedSignature = createHmac("sha256", token).update(input.rawBody).digest("hex");
  const signatureOk = signature.toLowerCase() === expectedSignature.toLowerCase();
  return {
    authorized: signatureOk,
    signatureValid: signatureOk,
    reason: signatureOk ? undefined : "Invalid X-Signature.",
  };
}

export type WebhookVerification = ReturnType<typeof verifyWebhookSignature>;
