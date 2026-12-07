import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyWebhookSignature } from "@/lib/webhook";

const body = JSON.stringify({ notification_type: "delivery_status", consignment_id: 1, status: "delivered" });

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Steadfast webhook verification", () => {
  it("rejects everything when no token is configured", () => {
    vi.stubEnv("STEADFAST_WEBHOOK_TOKEN", "");
    const result = verifyWebhookSignature({ rawBody: body, headers: headers({ authorization: "Bearer x" }) });
    expect(result.authorized).toBe(false);
    expect(result.reason).toMatch(/not configured/i);
  });

  it("rejects a wrong bearer token", () => {
    vi.stubEnv("STEADFAST_WEBHOOK_TOKEN", "super-secret");
    const result = verifyWebhookSignature({ rawBody: body, headers: headers({ authorization: "Bearer nope" }) });
    expect(result.authorized).toBe(false);
    expect(result.reason).toMatch(/bearer/i);
  });

  it("accepts a valid bearer token when signatures are optional", () => {
    vi.stubEnv("STEADFAST_WEBHOOK_TOKEN", "super-secret");
    vi.stubEnv("STEADFAST_WEBHOOK_REQUIRE_SIGNATURE", "false");
    const result = verifyWebhookSignature({ rawBody: body, headers: headers({ authorization: "Bearer super-secret" }) });
    expect(result.authorized).toBe(true);
    expect(result.signatureValid).toBe(false);
  });

  it("requires and validates the HMAC signature when enforcement is on", () => {
    vi.stubEnv("STEADFAST_WEBHOOK_TOKEN", "super-secret");
    vi.stubEnv("STEADFAST_WEBHOOK_REQUIRE_SIGNATURE", "true");
    const missing = verifyWebhookSignature({ rawBody: body, headers: headers({ authorization: "Bearer super-secret" }) });
    expect(missing.authorized).toBe(false);

    const signature = createHmac("sha256", "super-secret").update(body).digest("hex");
    const ok = verifyWebhookSignature({
      rawBody: body,
      headers: headers({ authorization: "Bearer super-secret", "x-signature": signature }),
    });
    expect(ok.authorized).toBe(true);
    expect(ok.signatureValid).toBe(true);

    const tampered = verifyWebhookSignature({
      rawBody: `${body} `,
      headers: headers({ authorization: "Bearer super-secret", "x-signature": signature }),
    });
    expect(tampered.authorized).toBe(false);
    expect(tampered.reason).toMatch(/signature/i);
  });
});
