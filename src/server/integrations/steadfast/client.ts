import "server-only";

import type {
  SteadfastCreateOrderRequest,
  SteadfastCreateOrderResponse,
  SteadfastPaymentResponse,
  SteadfastStatusResponse,
} from "@/server/integrations/steadfast/types";

const DEFAULT_BASE_URL = "https://portal.packzy.com/api/v1";
const REQUEST_TIMEOUT_MS = 25_000;

export class SteadfastError extends Error {
  constructor(
    message: string,
    readonly kind: "auth" | "validation" | "network" | "http" | "config",
    readonly httpStatus?: number,
    readonly responseBody?: unknown,
  ) {
    super(message);
    this.name = "SteadfastError";
  }
}

export type SteadfastResult<T> = {
  ok: boolean;
  httpStatus: number;
  body: T | null;
  raw: string;
  durationMs: number;
};

function credentials() {
  const apiKey = process.env.STEADFAST_API_KEY?.trim();
  const secretKey = process.env.STEADFAST_SECRET_KEY?.trim();
  if (!apiKey || !secretKey) {
    throw new SteadfastError(
      "Steadfast API credentials are not configured. Set STEADFAST_API_KEY and STEADFAST_SECRET_KEY.",
      "config",
    );
  }
  return { apiKey, secretKey };
}

export function steadfastBaseUrl(): string {
  return (process.env.STEADFAST_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/$/, "");
}

async function request<T>(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
): Promise<SteadfastResult<T>> {
  const { apiKey, secretKey } = credentials();
  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`${steadfastBaseUrl()}${path}`, {
      method: init.method,
      headers: {
        "Api-Key": apiKey,
        "Secret-Key": secretKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    throw new SteadfastError(
      error instanceof Error ? `Could not reach Steadfast: ${error.message}` : "Could not reach Steadfast.",
      "network",
    );
  }

  const raw = await response.text();
  let body: T | null = null;
  try {
    body = raw ? (JSON.parse(raw) as T) : null;
  } catch {
    body = null;
  }

  if (response.status === 401 || response.status === 403) {
    throw new SteadfastError("Steadfast rejected the API credentials.", "auth", response.status, body ?? raw);
  }
  if (response.status === 400 || response.status === 422) {
    throw new SteadfastError(
      extractMessage(body) ?? "Steadfast rejected the request payload.",
      "validation",
      response.status,
      body ?? raw,
    );
  }

  return { ok: response.ok, httpStatus: response.status, body, raw, durationMs: Date.now() - startedAt };
}

function extractMessage(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const message = record.message ?? record.error ?? record.errors;
  if (typeof message === "string") return message;
  if (message && typeof message === "object") {
    const first = Object.values(message as Record<string, unknown>)[0];
    if (Array.isArray(first) && typeof first[0] === "string") return first[0];
    if (typeof first === "string") return first;
  }
  return null;
}

/**
 * Books one parcel. Steadfast has no idempotency key; the invoice is the
 * de-duplication mechanism, so this function is never retried automatically.
 */
export async function createConsignment(
  payload: SteadfastCreateOrderRequest,
): Promise<SteadfastResult<SteadfastCreateOrderResponse>> {
  return request<SteadfastCreateOrderResponse>("/create_order", { method: "POST", body: payload });
}

export async function fetchStatusByConsignmentId(
  consignmentId: string | number,
): Promise<SteadfastResult<SteadfastStatusResponse>> {
  return request<SteadfastStatusResponse>(
    `/status_with_return_status_by_cid/${encodeURIComponent(String(consignmentId))}`,
    { method: "GET" },
  );
}

export async function fetchStatusByInvoice(invoice: string): Promise<SteadfastResult<SteadfastStatusResponse>> {
  return request<SteadfastStatusResponse>(`/status_by_invoice/${encodeURIComponent(invoice)}`, {
    method: "GET",
  });
}

export async function fetchTrackingsByInvoice(invoice: string): Promise<SteadfastResult<unknown>> {
  return request<unknown>(`/trackings_by_invoice/${encodeURIComponent(invoice)}`, { method: "GET" });
}

/** Returns one payout with every parcel it settled. */
export async function fetchPayment(paymentId: string): Promise<SteadfastResult<SteadfastPaymentResponse>> {
  return request<SteadfastPaymentResponse>(`/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
}

export function isSteadfastConfigured(): boolean {
  return Boolean(process.env.STEADFAST_API_KEY?.trim() && process.env.STEADFAST_SECRET_KEY?.trim());
}
