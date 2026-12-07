import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: { purchase: { findFirst: mocks.findFirst } } }));
vi.mock("@/server/services/inventory", () => ({}));
vi.mock("@/server/services/audit", () => ({}));
vi.mock("@/server/services/orders", () => ({}));

import { receivePurchase } from "@/server/services/purchases";

describe("purchase receiving store scope", () => {
  it("does not receive a purchase outside the active store", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(receivePurchase({ purchaseId: "other-purchase", storeId: "active-store", actorId: "user", lines: [] }))
      .rejects.toThrow("Purchase was not found");
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "other-purchase", storeId: "active-store" },
    }));
  });
});
