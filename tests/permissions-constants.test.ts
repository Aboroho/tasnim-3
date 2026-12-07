import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_KEYS, ROLE_PRESETS, hasAnyPermission, hasPermission } from "@/lib/permissions";
import { InternalOrderStatus, ReturnStatus, PurchaseStatus } from "@/generated/prisma/enums";
import {
  COURIER_STATUS_LABELS,
  FINAL_COURIER_STATUSES,
  INTERNAL_STATUS_LABELS,
  PURCHASE_STATUS_LABELS,
  RESERVING_STATUSES,
  RETURN_STATUS_LABELS,
} from "@/lib/constants";

describe("permission catalogue", () => {
  it("has unique keys", () => {
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
  });

  it("every role preset only references known permissions", () => {
    for (const preset of ROLE_PRESETS) {
      if (preset.permissions === "*") continue;
      for (const key of preset.permissions) {
        expect(PERMISSION_KEYS, `${preset.name} references unknown permission ${key}`).toContain(key);
      }
    }
  });

  it("the Admin preset holds every permission", () => {
    expect(ROLE_PRESETS.find((preset) => preset.name === "Admin")?.permissions).toBe("*");
  });

  it("checks permissions exactly, without wildcards", () => {
    expect(hasPermission(["orders.view"], "orders.view")).toBe(true);
    expect(hasPermission(["orders.view"], "orders.cancel")).toBe(false);
    expect(hasPermission([], "orders.view")).toBe(false);
    expect(hasAnyPermission(["orders.view"], ["orders.cancel", "orders.view"])).toBe(true);
  });

  it("exposes a label for every permission group member", () => {
    for (const permission of PERMISSIONS) {
      expect(permission.label.length, permission.key).toBeGreaterThan(0);
    }
  });
});

describe("status vocabulary", () => {
  it("labels every internal order status", () => {
    for (const status of Object.values(InternalOrderStatus)) {
      expect(INTERNAL_STATUS_LABELS[status], status).toBeTruthy();
    }
  });

  it("reservation statuses never include dispatched states", () => {
    expect(RESERVING_STATUSES).toEqual(["PENDING", "CONFIRMED"]);
  });

  it("labels every return and purchase status", () => {
    for (const status of Object.values(ReturnStatus)) {
      expect(RETURN_STATUS_LABELS[status], status).toBeTruthy();
    }
    for (const status of Object.values(PurchaseStatus)) {
      expect(PURCHASE_STATUS_LABELS[status], status).toBeTruthy();
    }
  });

  it("final courier statuses are a subset of the documented statuses", () => {
    for (const status of FINAL_COURIER_STATUSES) {
      expect(COURIER_STATUS_LABELS[status], status).toBeTruthy();
    }
  });
});
