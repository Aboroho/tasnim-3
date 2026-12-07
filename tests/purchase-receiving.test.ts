import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  receive: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireActionActor: mocks.actor }));
vi.mock("@/server/services/purchases", () => ({ receivePurchase: mocks.receive }));

import { ReceivePurchaseForm } from "@/features/purchases/receive-form";
import { receivePurchaseAction } from "@/server/actions/purchases";

describe("purchase receiving form and action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.actor.mockResolvedValue({ userId: "user-1", storeId: "store-1" });
    mocks.receive.mockResolvedValue({ receiptNumber: "GRN-1" });
  });

  it("includes the purchase ID in the submitted form", () => {
    const html = renderToStaticMarkup(createElement(ReceivePurchaseForm, { purchaseId: "purchase-1", lines: [] }));
    expect(html).toContain('name="purchaseId" value="purchase-1"');
  });

  it("passes the submitted purchase and authenticated store to the service", async () => {
    const form = new FormData();
    form.set("purchaseId", "purchase-1");
    form.set("payload", JSON.stringify({ lines: [{ purchaseItemId: "item-1", quantity: 2 }] }));
    const result = await receivePurchaseAction(null, form);
    expect(result?.ok).toBe(true);
    expect(mocks.receive).toHaveBeenCalledWith(expect.objectContaining({
      purchaseId: "purchase-1", storeId: "store-1", actorId: "user-1",
      lines: [{ purchaseItemId: "item-1", quantity: 2, discrepancyNote: undefined }],
    }));
  });

  it("rejects a missing purchase ID before looking up a purchase", async () => {
    const form = new FormData();
    form.set("payload", JSON.stringify({ lines: [{ purchaseItemId: "item-1", quantity: 1 }] }));
    const result = await receivePurchaseAction(null, form);
    expect(result?.ok).toBe(false);
    expect(mocks.receive).not.toHaveBeenCalled();
  });
});
