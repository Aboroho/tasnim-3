"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState } from "@/server/errors";
import {
  confirmPaymentSettlement,
  excludeSettlementLine,
  fetchPaymentSettlement,
  manuallyMatchLine,
  markPaymentReviewed,
} from "@/server/services/payments";

export async function fetchPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let paymentDbId: string;
  try {
    const { userId } = await requireActionActor("payments.create");
    const paymentId = String(formData.get("paymentId") ?? "").trim();
    const result = await fetchPaymentSettlement({ paymentId, actorId: userId });
    paymentDbId = result.paymentDbId;
    revalidatePath("/payments");
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/payments/${paymentDbId}`);
}

export async function matchSettlementLineAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("payments.confirm");
    const lineId = String(formData.get("lineId") ?? "");
    const orderId = String(formData.get("orderId") ?? "");
    await manuallyMatchLine({ lineId, orderId, actorId: userId });
    const paymentDbId = String(formData.get("paymentDbId") ?? "");
    revalidatePath(`/payments/${paymentDbId}`);
    return { ok: true, data: undefined, message: "Line matched to the order." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function excludeSettlementLineAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("payments.confirm");
    const lineId = String(formData.get("lineId") ?? "");
    await excludeSettlementLine({
      lineId,
      actorId: userId,
      note: String(formData.get("note") ?? "") || undefined,
    });
    revalidatePath(`/payments/${String(formData.get("paymentDbId") ?? "")}`);
    return { ok: true, data: undefined, message: "Line excluded from this settlement." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function reviewPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("payments.confirm");
    const paymentDbId = String(formData.get("paymentDbId") ?? "");
    await markPaymentReviewed({ paymentDbId, actorId: userId, note: String(formData.get("note") ?? "") || undefined });
    revalidatePath(`/payments/${paymentDbId}`);
    return { ok: true, data: undefined, message: "Marked as reviewed." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function confirmSettlementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("payments.confirm");
    const paymentDbId = String(formData.get("paymentDbId") ?? "");
    const result = await confirmPaymentSettlement({ paymentDbId, actorId: userId });
    revalidatePath(`/payments/${paymentDbId}`);
    revalidatePath("/payments");
    revalidatePath("/orders");
    return {
      ok: true,
      data: undefined,
      message: `Settlement confirmed. ${result.allocated} order(s) updated; earlier settlements preserved.`,
    };
  } catch (error) {
    return toActionError(error);
  }
}
